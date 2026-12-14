# Protocol conformance kit

Checks a server against the [live data protocol](../../docs/PROTOCOL.md). It runs every line of the conformance checklist, numbers 1 to 83, using only the HTTP polling binding, the fixture table `cg_conformance` and the reset endpoint. Tests 84 to 92 are optional presence checks. See [Presence checks](#presence-checks). Tests 93 to 102 are optional viewport checks and tests 103 to 120 optional pivot checks, 120 among them. Test 121 is a baseline text order check.

It has no dependencies. You need Node 20 or later.

## Run it

```bash
node tools/protocol-conformance/run.mjs --url http://localhost:8080
```

`--url` is the server's base URL, so `{base}/tables/cg_conformance` must be the table. Use no trailing slash.

| Option | Meaning |
| --- | --- |
| `--url <base>` | Base URL. Required. |
| `--header "Name: value"` | Add a request header, such as `Authorization`. Repeat for more. |
| `--only <list>` | Run only some numbers, for example `1,5,10-12`. |
| `--timeout <ms>` | Per-request timeout. Default 15000. |

The credentials must give full access to the fixture table.

## Output

```text
PASS  01  reset returns resetDone for cg_conformance with an integer seq
FAIL  29  a set on the same field with a stale version is rejected with version_conflict
          results[0]: expected rejected with version_conflict, got {...}
SKIP  63  long poll waits, then replies early when a change arrives
          skipped, maxWait is below 2

66 passed, 1 failed, 10 skipped, 77 run
```

The exit code is 0 when nothing failed, 1 when a test failed and 2 for bad arguments. A skip is not a failure. Tests 63 and 68 skip when `limits.maxWait` is below 2. Tests 69 to 83 skip when `tableInfo.features.grouping` is not `true`. Tests 84 to 92 skip when `features.presence` is not `true`. Tests 93 to 102 skip when `features.viewport` is not `true`, and test 94 skips when it is. Tests 103 to 120 skip when `features.pivot` is not `true`, and test 112 skips when it is. Test 120 also skips without `features.pivotGrandTotal` and `features.pivotFilters`. Test 121 checks text order by code point and always runs. Tests 116 to 118 also skip without `features.pivotSubtotals`, and test 119 skips when it is `true`.

Each test calls the reset endpoint first and uses a fresh client id. Test 7 reads every reply from the whole run, so it runs last and covers only the tests you chose.

Test 26 follows `features.regex`: it expects a refusal when the flag is false and the documented result when it is true.

## Presence checks

Tests 84 to 92 run only when the server's `tableInfo` has `features.presence: true`, and skip otherwise. They use the HTTP binding.

| Test | Checks |
| --- | --- |
| 69 | `GET .../presence` without a valid `clientId` is `400 bad_request`. |
| 70 | A `POST` returns a `presenceList` of the others, with `user`, `cell` and an RFC 3339 `at`, and never the caller. |
| 71 | A `GET` returns the others and leaves out the caller. |
| 72 | A new cell replaces the old one, and a `null` cell removes the entry at once. |
| 73 | The user is not copied from the message. |
| 74 | Presence leaves `seq` and the change history alone. |
| 75 | Bad bodies are `400 bad_request`. |
| 76 | A fixture reset clears presence. |
| 77 | An entry expires 30 seconds after it was last received, and a resend keeps it. This test takes about 31 seconds. |

The kit has one credential, so it cannot check that entries for rows and columns a caller may not read are filtered out. Test that against your own authorisation rules. The `examples/server-node` tests do.

## Reference server

`reference-server.mjs` is a small in-memory server that implements the baseline binding for the fixture table. It exists so the kit can be tested before real servers are ready.

```bash
node tools/protocol-conformance/reference-server.mjs --port 8080
node tools/protocol-conformance/run.mjs --url http://localhost:8080
```

`--presence` turns on the presence paths and sets `features.presence`. Entries live for 30 seconds and every user is the same fixed user.

`--regex` turns on `regex` filters. It uses the built-in engine with no time limit, so do not copy that into a real server. See the security rules in the protocol page.

### Broken modes

`--mode <name>` breaks one rule on purpose.

| Mode | Fault | Caught by |
| --- | --- | --- |
| `ignore-versions` | Never returns `version_conflict`. | 29, 46, 48 |
| `replay-twice` | Does not store results, so a resent mutation is applied again. | 51, 53 |
| `reject-bumps-seq` | A mutation with every operation rejected still moves `seq`. | 35 |
| `nulls-first` | Empty cells sort first by default. | 17 |
| `reset-keeps-seq` | A fixture reset leaves `seq` where it was. | 61, 65, 68 |
| `reuse-keys` | A removed key can be added again. | 66 |
| `stale-long-poll` | A held long poll that a reset overtakes still answers `changes`. | 68 |
| `groups-ignore-filters` | Group counts ignore the filters and quick search. | 76, 77 |
| `presence-echoes-caller` | The presence list includes the caller. Needs `--presence`. | 85, 86 |
| `presence-trusts-user` | The user is copied from the message. Needs `--presence`. | 88 |

## Self-test

```bash
node --test tools/protocol-conformance/selftest.test.mjs
```

This starts the reference server on a free port, and checks that the kit passes the correct server and fails each broken mode. It also checks the CLI exit codes. It takes about 30 seconds because of the long-poll tests.

## Files

| File | Contents |
| --- | --- |
| `run.mjs` | Command line entry point. |
| `kit.mjs` | The 121 tests and the runner. |
| `fixture.mjs` | The fixture columns and seed rows, written from the protocol page. |
| `reference-server.mjs` | The reference server and its broken modes. |
| `selftest.test.mjs` | The self-test. |

## Shared tables

`protocol-tables.json` is the master list of operators, aggregates, limits and error codes. The reference server reads it. The Node and PHP examples keep a copy in their `src/` folders. Run `node --test tools/protocol-conformance/` to check that every copy and every server agree. After you edit the master, copy it over both example copies.
