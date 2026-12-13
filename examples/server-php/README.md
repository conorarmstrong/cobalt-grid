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
| `POST` | `/conformance/reset` | `resetDone`. Puts the fixture back to its seed. Only with `CG_CONFORMANCE=1`. |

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
| `CG_MAX_WAIT` | `25` with the built-in server and `PHP_CLI_SERVER_WORKERS` above 1, else `0` | Longest long-poll wait in seconds, 0 to 30. `0` turns long polling off. The built-in server with one worker ignores a higher value and uses `0`. |
| `CG_SSE` | off | Set to `1` to serve `/events`. |
| `CG_CONFORMANCE` | off | Set to `1` to add `/conformance/reset`, which wipes the table. For testing only. |
| `CG_TOKEN` | none | When set, every request needs `Authorization: Bearer <token>`. SSE also takes `?token=`. |
| `CG_CORS_ORIGIN` | `*` with no `CG_TOKEN`, else none | The one origin allowed to call the server from a browser, sent as `Access-Control-Allow-Origin`. With `CG_TOKEN` set and this unset, no CORS headers are sent. |

Warning: without `CG_TOKEN` this server has no sign-in and, by default, allows every origin. Any web page you open in the same browser can read and change the table while the server runs. Set `CG_TOKEN`, or bind to a port you do not leave running, before you run it next to other sites.

### Long polling and SSE need more than one worker

The built-in server runs one request at a time unless `PHP_CLI_SERVER_WORKERS` is above 1. A held long poll or an open event stream would block every other request, including the mutation that should wake it.

Long polling is therefore on by default only when the built-in server has more than one worker. It then waits up to 25 seconds, so the conformance kit runs test 63:

```bash
PHP_CLI_SERVER_WORKERS=4 php -S localhost:8080 -t public
```

With one worker, long polling is off even if `CG_MAX_WAIT` is set, so a held request cannot block the only worker. Under PHP-FPM or Apache the server cannot tell how many workers there are, so set `CG_MAX_WAIT` yourself. SSE is always opt-in. To add it:

```bash
PHP_CLI_SERVER_WORKERS=4 CG_SSE=1 php -S localhost:8080 -t public
```

`PHP_CLI_SERVER_WORKERS` is not available on Windows. Without long polling, clients poll every two seconds, as the protocol says. The SSE endpoint closes after 30 seconds and the browser reconnects with `Last-Event-ID`.

## Files

| File | Purpose |
| --- | --- |
| `public/index.php` | Entry point, routing, headers, token check. |
| `src/http.php` | Errors, JSON output, body and header helpers. |
| `src/db.php` | Column allow-list, SQLite connection, schema, seed. |
| `src/blocks.php` | `tableInfo`, sort, filter and search pushdown. |
| `src/groups.php` | Server-side grouping and aggregates with SQL `GROUP BY`. |
| `src/mutations.php` | Mutations, row versions, temporary keys, replay. |
| `src/changes.php` | Changes since N, SSE, fixture reset. |
| `tests/run.php` | The test script. |

## How it works

- **Allow-listed columns.** Column keys from a request are looked up in the list in `src/db.php`. The SQL name comes from that list. No request text is added to a query. Every value is a bound parameter. Text filters use `instr` and `substr`, so `%` and `_` are plain characters.
- **Natural order** is an integer `ord` column. Adding or moving a row shifts later rows up by one inside the transaction.
- **One transaction per mutation.** `BEGIN IMMEDIATE` takes the SQLite write lock first. The replay check, the operations, the change event, the new `seq` and the stored result commit together. Two requests cannot take the same `seq`, and a duplicate waits for the original and then reads its stored result.
- **Consistent reads.** A block read runs in one transaction, so rows, `totalRows` and `seq` match. SQLite runs in WAL mode so readers do not block the writer.
- **Fixture reset** raises `seq` by one without recording an event. It discards history, so `retainedFrom` becomes the new `seq` and every earlier client gets a `reset`. It also clears stored results and the removed-keys record.
- **Removed keys are retired.** A removed row's key goes into the `cg_removed` table. An `add` with a client key that is there is rejected with `duplicate_key`. Only the fixture reset clears it. A database file from an earlier version gets the table on the next request. Keys removed before the upgrade are not in it.
- **Long polling and SSE** read the stored history again each time they wake, so a reset or expiry during the wait is answered with `reset`.
- **Temporary keys.** A `set`, `remove` or `move` with a `tmp:` key that no accepted `add` earlier in the same mutation created is rejected with `unknown_row`.
- **History** keeps the latest 1000 events. Older ones are deleted and a client behind them gets a `reset` with reason `expired`. Stored results are kept for three days.

## Limits of this example

- There is no per-row authorisation. Of the security requirements in the protocol, this example does not implement:
  - 1, per-user authentication. `CG_TOKEN` is one shared secret, and with it unset there is none.
  - 2, authorisation per table, row and column. Every caller sees every row and column. Only the fixed `editable` flag on columns is enforced. The add and remove entries for rows that become visible or hidden do not arise.
  - 6, rate limiting.
  - 9, presence identity. Presence is not offered.
  - 12 and the SSE token rules. The `?token=` value is the same long-lived `CG_TOKEN`, not a one-use token that expires within 60 seconds, and the query string is not redacted from logs. Use a cookie or put a token service in front.
  - 10 is met. The reset endpoint is off unless you set `CG_CONFORMANCE=1`.

  It does meet 3, 4, 5, 7, 8 and 11: allow-listed columns, bound parameters, limits and a 1 MiB body cap, value validation, no regex, and generic error messages.
- `/conformance/reset` is off by default. Set `CG_CONFORMANCE=1` to run the test kit.
- There is no rate limiting.
- Quick search and sorting fold ASCII letters only, which is what the protocol requires. Other letters are compared as they are.
- `regex` filters, presence and WebSocket are not offered.
- Viewport and pivot are not supported. `features` leaves them out, and a `viewport` message or a block request with `pivot` is answered with `400 bad_request`, as the protocol asks.
- Grouping is on (`features.grouping`). One level is read per request. Group values, filters and search terms are bound parameters, and group and aggregate columns come from the allow-list.
- Only the fixture table exists. To serve your own, add a table to `cg_tables()` in `src/db.php` and start with a fresh database file.

## Shared tables

`src/protocol-tables.json` lists the filter operators and aggregates for each column type, the limits and the error codes. The server reads it at run time, so keep it next to `blocks.php` when you copy the folder. The master copy is `tools/protocol-conformance/protocol-tables.json`. A test fails if the copies differ.
