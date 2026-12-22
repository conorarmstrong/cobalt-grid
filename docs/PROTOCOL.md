# Live data protocol, version 1

This page is the contract between a Cobalt Grid client and a server that holds the data. It covers reading rows in blocks, sending edits, acknowledging or rejecting them, pushing accepted changes to every client, and catching up after a gap. Any backend that follows it can serve the grid. It is written so that a server, a client and a test kit can be built separately and still work together.

Related pages: [API reference](API.md), [Architecture](ARCHITECTURE.md), [Roadmap](../ROADMAP.md).

The words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as in RFC 2119. A rule without one of these words is descriptive.

## Contents

1. [Overview](#overview)
2. [Concepts](#concepts)
3. [Encoding rules](#encoding-rules)
4. [Table information](#table-information)
5. [Reading rows](#reading-rows)
6. [Grouping (optional)](#grouping-optional)
7. [Pivot (optional)](#pivot-optional)
8. [Viewport (optional)](#viewport-optional)
9. [Writing: the mutation](#writing-the-mutation)
10. [Mutation results](#mutation-results)
11. [Pushed changes](#pushed-changes)
12. [Ordering, gaps and resync](#ordering-gaps-and-resync)
13. [Idempotent replay](#idempotent-replay)
14. [Client behaviour](#client-behaviour)
15. [Presence (optional)](#presence-optional)
16. [Request errors](#request-errors)
17. [Binding: HTTP with polling](#binding-http-with-polling)
18. [Binding: Server-Sent Events (optional)](#binding-server-sent-events-optional)
19. [Binding: WebSocket (optional)](#binding-websocket-optional)
20. [Security requirements](#security-requirements)
21. [Conformance](#conformance)
22. [Decisions](#decisions)

## Overview

| Message | Direction | Purpose |
| --- | --- | --- |
| `tableInfo` | server to client | Columns, key mode, limits, features and current sequence number. |
| `blockRequest` | client to server | Ask for rows `startRow` to `endRow` under a sort, filters and search. |
| `blockResponse` | server to client | The rows, each with key and version, the total and the sequence number. |
| `mutation` | client to server | An ordered list of operations: `set`, `add`, `remove`, `move`. |
| `mutationResult` | server to client | One result per operation, plus the sequence number of the change it produced. |
| `change` | server to client | One accepted mutation, as it happened, for every client. |
| `changes` | server to client | A run of `change` events after a given sequence number. |
| `reset` | server to client | The client is too far behind or ahead. It must reload. |
| `heartbeat` | server to client | Keeps a push stream alive and reports the current sequence number. |
| `subscribe` | client to server | WebSocket only. Start the change stream after a sequence number. |
| `viewport` | client to server | Optional. The rows the client has on show. |
| `viewportAck` | server to client | Optional. The reply to `viewport`. |
| `presence` | both | Optional. Which cell a user is on. |
| `presenceList` | server to client | Optional. Everyone else's presence. |
| `error` | server to client | The whole request failed. |
| `resetDone` | server to client | Conformance only. The fixture table is back to its seed state. |

Three bindings carry these messages. HTTP with polling is the baseline and every server MUST implement it. Server-Sent Events and WebSocket are optional and only add a faster way to receive changes.

## Concepts

### Server authority

The server holds the true state of every row. It decides whether each operation is accepted and in what order accepted changes happen. A client applies its own edits at once so the grid feels instant, but such an edit is pending until the server accepts it. Every client converges on the server's order.

### Table

A table is a named set of rows with a fixed list of columns. Every message names its table. Sequence numbers, history and idempotency records are kept per table.

### Row key

Every row has a key: a string that identifies the row in every client and never changes while the row exists. Keys are strings on the wire even when the database uses integers. A database id `42` is sent as `"42"`.

There are two ways to key a new row.

- **Client keys, the default.** The client generates the key, normally a UUID, and the server stores it as given. No swap is ever needed.
- **Temporary keys.** For databases that assign their own keys. The client gives the new row a temporary key that starts with `tmp:`. The server stores the row under a key of its own and returns the mapping from temporary key to real key. The client then replaces the key in place.

A table states which ways it accepts in `tableInfo.keyMode`: `"client"`, `"server"` or `"both"`.

### Row version

Every row has a version: an integer that starts at `1` when the row is created and goes up by exactly `1` for every accepted operation that changes the row. A `set` and a `move` each change the row. A `remove` ends it. A client states the version its edit was based on, so the server can tell whether the row moved on in the meantime.

### Sequence number

Every table has a sequence number, `seq`: an integer that goes up by exactly `1` for each change the server accepts. One accepted mutation is one change, however many operations it holds. A mutation in which every operation is rejected produces no change and does not move `seq`. `seq` never goes down for the life of a table, including across a fixture reset. A client remembers the last `seq` it applied and uses it to detect gaps and to catch up.

### Client id

A client id names one running client: one grid instance in one browser tab. The client generates it, normally a UUID, when it starts. It is not a user id. One user with two tabs has two client ids. The server uses it for idempotency and echoes it in change events so a client can recognise its own changes.

### Client mutation id

Every mutation carries a mutation id chosen by the client. It MUST be unique among all mutations the same client id sends to the same table. A decimal counter as a string (`"1"`, `"2"`, ...) is enough. The pair of client id and mutation id identifies the mutation.

### Idempotency

Networks drop replies, so a client resends a mutation when it is unsure whether it arrived. The server MUST recognise a resent mutation by its table, client id and mutation id, return the original result and not apply it a second time. See [Idempotent replay](#idempotent-replay).

### Natural order

Every table has a natural order: the order rows appear in when no sort is applied. A new row goes where its position hint says, or at the end. A `move` changes the natural order. Natural order also breaks ties in every sort, so paging is stable.

## Encoding rules

These rules apply to every message in every binding.

- Messages are JSON objects in UTF-8.
- Every message has a `type` field, a string naming the message. A receiver MUST reject a message whose `type` is missing or wrong for where it was sent.
- Every message except `error` and `heartbeat` has a `table` field. In the HTTP binding, the table in the body MUST match the table in the path, or the server answers `400 bad_request`.
- Receivers MUST ignore fields they do not know. This lets later versions add fields.
- A field marked optional may be absent. Absent and `null` are different only where this page says so.
- All integers (`seq`, `version`, `startRow`, `endRow`, `totalRows`, `index`, `since`, `limit`) are whole JSON numbers from `0` to `9007199254740991`.

### Identifier formats

| Identifier | Format |
| --- | --- |
| Table name | `^[A-Za-z_][A-Za-z0-9_]{0,63}$` |
| Column key | `^[A-Za-z_][A-Za-z0-9_.]{0,63}$` |
| Row key | Any string of 1 to 256 characters. Real keys MUST NOT start with `tmp:`. |
| Temporary key | `tmp:` followed by 1 to 252 characters. |
| Client id | `^[A-Za-z0-9._:-]{1,64}$` |
| Mutation id | `^[A-Za-z0-9._:-]{1,64}$` |

### Column types and cell values

Version 1 has four column types. Every cell value is a JSON scalar or `null`.

| Type | JSON value | Notes |
| --- | --- | --- |
| `text` | string | `""` and `null` are both empty. |
| `number` | number | Finite. JSON has no NaN or Infinity. |
| `boolean` | `true` or `false` | |
| `date` | string `YYYY-MM-DD` | A real calendar date. No time, no zone. |

Cobalt Grid data types map onto these: `currency`, `percent`, `progress` and `rating` are `number`; `select` and `badge` are `text` or `number` by their option values. Other data types are a client concern.

A cell is **empty** when its value is `null`, or `""` in a `text` column.

Two values are **equal** when both are `null`, or both are numbers with the same numeric value (`1` equals `1.0`), or both are strings with the same characters, or both are the same boolean. A string and a number are never equal.

**Case folding** turns `A` to `Z` into `a` to `z`. Servers MUST fold ASCII letters and SHOULD fold other letters by Unicode simple lowercase mapping. The conformance fixture uses ASCII only.

**Text form** of a value, used by quick search: a string as it is; a number as its shortest round-trip decimal form without exponent and without a trailing `.0` (`3`, `2.5`, `-0.125`); a boolean as `true` or `false`; a date as `YYYY-MM-DD`. Empty cells have no text form.

## Table information

The client reads this once when it starts. The server lists only the columns the caller may see.

`tableInfo` fields:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"tableInfo"` | yes | |
| `protocol` | integer | yes | `1`. |
| `table` | string | yes | Table name. |
| `keyMode` | `"client"`, `"server"` or `"both"` | yes | Which ways of keying new rows the table accepts. |
| `seq` | integer | yes | Current sequence number. |
| `columns` | array of column objects | yes | In display order. |
| `limits` | object | yes | See below. |
| `features` | object | yes | See below. |

Column object:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `key` | string | yes | Column key. |
| `type` | `"text"`, `"number"`, `"boolean"` or `"date"` | yes | |
| `nullable` | boolean | yes | Whether `null` is a valid value. |
| `editable` | boolean | yes | Whether this caller may `set` it or give it in `add`. |
| `sortable` | boolean | yes | Whether it may appear in `sortModel`. |
| `filterable` | boolean | yes | Whether it may appear in `filters`. |
| `searchable` | boolean | yes | Whether quick search looks at it. |

`limits`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `maxBlockSize` | integer | yes | Largest `endRow - startRow`. At least `100`. |
| `maxOperations` | integer | yes | Most operations in one mutation. At least `100`. |
| `maxChanges` | integer | yes | Most events in one `changes` reply. At least `100`. |
| `maxWait` | integer | yes | Longest long-poll wait in seconds, `0` to `30`. `0` means no long polling. |

`features`, every field a boolean. These five are required: `longPoll`, `sse`, `websocket`, `presence`, `regex`. `grouping`, `viewport`, `pivot`, `pivotGrandTotal`, `pivotFilters` and `pivotSubtotals` are optional and mean `false` when absent, so a server written before them stays valid. `pivotGrandTotal` says the server takes the pivot `grandTotal` field, `pivotFilters` the pivot `filters` field and `pivotSubtotals` the pivot `rowSubtotals` field. A client sends those fields only to a server that sets them. See [Grouping (optional)](#grouping-optional), [Pivot (optional)](#pivot-optional) and [Viewport (optional)](#viewport-optional).

```json
{
  "type": "tableInfo",
  "protocol": 1,
  "table": "orders",
  "keyMode": "client",
  "seq": 1042,
  "columns": [
    { "key": "customer", "type": "text", "nullable": false, "editable": true, "sortable": true, "filterable": true, "searchable": true },
    { "key": "total", "type": "number", "nullable": true, "editable": true, "sortable": true, "filterable": true, "searchable": false },
    { "key": "shipped", "type": "boolean", "nullable": false, "editable": true, "sortable": true, "filterable": true, "searchable": false },
    { "key": "due", "type": "date", "nullable": true, "editable": false, "sortable": true, "filterable": true, "searchable": false }
  ],
  "limits": { "maxBlockSize": 500, "maxOperations": 500, "maxChanges": 500, "maxWait": 25 },
  "features": { "longPoll": true, "sse": true, "websocket": false, "presence": false, "regex": false }
}
```

## Reading rows

The block request and response carry exactly the fields of `ServerBlockRequest` and `ServerBlockResponse` in `packages/core/src/types.ts`, with the same names, plus what live data needs: `table`, and per row a key and a version.

### blockRequest

| Field | Type | Required | Maps to |
| --- | --- | --- | --- |
| `type` | `"blockRequest"` | yes | |
| `table` | string | yes | |
| `startRow` | integer | yes | `ServerBlockRequest.startRow`, inclusive. |
| `endRow` | integer | yes | `ServerBlockRequest.endRow`, exclusive. MUST be greater than `startRow`. |
| `sortModel` | array of sort items | yes | `ServerBlockRequest.sortModel`. May be empty. |
| `filters` | array of filters | yes | `ServerBlockRequest.filters`. May be empty. |
| `quickSearch` | string | yes | `ServerBlockRequest.quickSearch`. May be `""`. |
| `groupColumns` | array of column keys | yes | `ServerBlockRequest.groupColumns`. May be empty. Non-empty only with `features.grouping`. |
| `groupKeys` | array of group values | no | `ServerBlockRequest.groupKeys`. The path of the group being opened. Default `[]`. Only with `features.grouping`. |
| `aggregates` | array of aggregate items | no | `ServerBlockRequest.aggregates`. Default `[]`. Only with `features.grouping`. |
| `pivot` | pivot object | no | `ServerBlockRequest.pivot`. Only with `features.pivot`. See [Pivot (optional)](#pivot-optional). |

Sort item, as `SortModelItem`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `colKey` | string | yes | A column with `sortable: true`. |
| `direction` | `"asc"` or `"desc"` | yes | |
| `nullsPosition` | `"first"` or `"last"` | no | Default `"last"`, in both directions. |

Filter, as `ColumnFilter`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `colKey` | string | yes | A column with `filterable: true`. |
| `operator` | string | yes | One of the sixteen operators below. |
| `value` | scalar or array | depends | See the operator table. |
| `valueTo` | scalar | only for `between` | Upper bound. |
| `caseSensitive` | boolean | no | Default `false`. Applies only where the operator table says. |

```json
{
  "type": "blockRequest",
  "table": "orders",
  "startRow": 100,
  "endRow": 200,
  "sortModel": [
    { "colKey": "due", "direction": "asc", "nullsPosition": "first" },
    { "colKey": "total", "direction": "desc" }
  ],
  "filters": [
    { "colKey": "customer", "operator": "contains", "value": "acme" },
    { "colKey": "total", "operator": "between", "value": 100, "valueTo": 500 },
    { "colKey": "shipped", "operator": "equals", "value": false }
  ],
  "quickSearch": "north depot",
  "groupColumns": []
}
```

### Sorting

Rows are ordered by each sort item in turn. Rows that tie on every item keep their natural order, whatever the directions. The resulting order MUST be total and the same on every request for the same state, so consecutive blocks never repeat or skip a row.

- `number`: numeric order.
- `date`: chronological order.
- `boolean`: `false` before `true`.
- `text`: after case folding, by Unicode code point. Servers MAY use natural number order ("item2" before "item10") but the conformance fixture does not rely on it.
- `desc` reverses the order of non-empty values only.
- Empty cells go last unless `nullsPosition` is `"first"`. This holds for `desc` too.

With an empty `sortModel`, rows come in natural order.

### Filtering

Every filter in `filters` must pass. They are joined by AND. The same column may appear in more than one filter. `CompoundFilter` is not part of version 1, and the wire format has not changed.

The grid can hold more than this: several conditions on one column joined by OR, and a compound filter. `@cobalt-grid/sync` sends only what the list above can say. A compound filter that joins by AND only, and a column filter with several conditions joined by AND, are flattened into `filters`, so `qty > 1` and `qty < 5` go as two filters on `qty`. A filter that needs OR cannot be said in version 1. The client does not send it, and does not send part of it. The block request fails with a `bad_request` error that names the reason, and the grid shows its error overlay. A `relative` filter, such as `thisWeek`, goes out as a `between` over the dates it covers on the day of the request, counting weeks from the column's `filterParams.weekStartsOn` and from Monday when it has none. The wire format does not change. Operators that are not in the table, such as a grid column's own conditions, are sent by key and a server answers `400 bad_request`, as for any unknown operator.

The operators are exactly the members of `FilterOperator`. A filter whose operator is not allowed for the column's type is a `400 bad_request`. So is a `value` of the wrong JSON type: a `number` column takes numbers, a `date` column takes `YYYY-MM-DD` strings, a `boolean` column takes booleans, a `text` column takes strings.

| Operator | Column types | `value` | Row passes when | Empty cells | `caseSensitive` |
| --- | --- | --- | --- | --- | --- |
| `contains` | text | string | the cell contains `value` | never pass | yes |
| `notContains` | text | string | the cell does not contain `value` | never pass | yes |
| `startsWith` | text | string | the cell starts with `value` | never pass | yes |
| `endsWith` | text | string | the cell ends with `value` | never pass | yes |
| `equals` | all | scalar, not null | the cell equals `value` | never pass | yes, text only |
| `notEquals` | all | scalar, not null | the cell does not equal `value` | never pass | yes, text only |
| `gt` | text, number, date | scalar, not null | cell `>` value | never pass | yes, text only |
| `gte` | text, number, date | scalar, not null | cell `>=` value | never pass | yes, text only |
| `lt` | text, number, date | scalar, not null | cell `<` value | never pass | yes, text only |
| `lte` | text, number, date | scalar, not null | cell `<=` value | never pass | yes, text only |
| `between` | number, date | scalar, not null; `valueTo` too | `min(value, valueTo) <= cell <= max(value, valueTo)` | never pass | no |
| `in` | all | array of scalars, may hold `null` | the cell equals one member | pass only if the array holds `null` | no, always exact |
| `notIn` | all | array of scalars, may hold `null` | the cell equals no member | pass unless the array holds `null` | no, always exact |
| `isEmpty` | all | ignored | the cell is empty | pass | no |
| `isNotEmpty` | all | ignored | the cell is not empty | never pass | no |
| `regex` | text | string | the pattern matches anywhere in the cell | never pass | yes |

Rules that go with the table:

- Text comparisons fold case on both sides unless `caseSensitive` is `true`. Ordering for `gt` to `lte` on text is by code point after folding.
- An empty `in` array matches no row. An empty `notIn` array matches every row.
- `regex` is optional. A server with `features.regex: false` MUST answer a `regex` filter with `400 bad_request`. A server that supports it uses ECMAScript pattern syntax, unanchored, folding case unless `caseSensitive` is `true`. An invalid pattern is a `400 bad_request`. See [Security requirements](#security-requirements) before enabling it.

### Quick search

`quickSearch` is trimmed, case folded and split on runs of whitespace into tokens. An empty result means no search. A row passes when every token is a substring of the case-folded text form of at least one column with `searchable: true`. A token never matches across two columns. This is what the grid does on the client.

### Group columns

`groupColumns` carries the grid's group columns, outermost first. A server MUST check each key against the visible columns and answer `400 bad_request` for an unknown one.

A server with `features.grouping` of `false`, or with no `grouping` field, MUST answer a request with a non-empty `groupColumns`, a non-empty `groupKeys` or a non-empty `aggregates` with `400 bad_request`. It MUST NOT ignore them and return flat rows, because the client would then show rows it believes are grouped. A client MUST send `groupColumns: []` to such a server and leave grouping to the grid, which groups the rows it holds.

Servers that support grouping follow [Grouping (optional)](#grouping-optional).

### blockResponse

| Field | Type | Required | Maps to |
| --- | --- | --- | --- |
| `type` | `"blockResponse"` | yes | |
| `table` | string | yes | |
| `startRow` | integer | yes | Echoes the request. |
| `endRow` | integer | yes | Echoes the request. |
| `totalRows` | integer | yes | `ServerBlockResponse.totalRows`: rows passing the filters and search. |
| `seq` | integer | yes | The sequence number this read reflects. |
| `rows` | array of row objects | yes | `ServerBlockResponse.rows`. Empty when `groups` or `pivotRows` is present. |
| `groups` | array of group objects | no | Present only when the request opened a group level. See [Grouping (optional)](#grouping-optional). |
| `pivotRows` | array of objects | no | Present only when the request had `pivot`. Then `rows` is `[]`. See [Pivot (optional)](#pivot-optional). |
| `pivotColumns` | array of column objects | no | Present with `pivotRows`. The columns the pivot made. |

Row object:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `key` | string | yes | Row key. |
| `version` | integer | yes | Row version. |
| `values` | object | yes | One entry per column in `tableInfo.columns`, by column key, `null` where empty. No other entries. |

Rules:

- Without `groups`, `rows` holds exactly `max(0, min(endRow, totalRows) - startRow)` rows, in order. With `groups`, `rows` is `[]` and `groups` holds that many group objects.
- The rows, `totalRows` and `seq` MUST come from one consistent read. The rows reflect every change up to and including `seq` and none after it. A database transaction around the read is enough.
- `endRow - startRow` greater than `limits.maxBlockSize` is a `413 too_large`. The server does not clamp.

A client maps a response onto `ServerBlockResponse` by turning each row object into a record built from `values`, keyed by `key` through `getRowId`, and keeping `version` beside it.

```json
{
  "type": "blockResponse",
  "table": "orders",
  "startRow": 100,
  "endRow": 200,
  "totalRows": 102,
  "seq": 1042,
  "rows": [
    { "key": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e", "version": 3, "values": { "customer": "Acme North", "total": 240, "shipped": false, "due": "2026-12-01" } },
    { "key": "c9f0f895-fb98-4b91-a2c4-6a1e8d1e5f27", "version": 1, "values": { "customer": "Acme South", "total": 120.5, "shipped": false, "due": null } }
  ]
}
```

## Grouping (optional)

Grouping is optional. A server that supports it sets `features.grouping: true`. Version 1 stays version 1: the new request and response fields are optional and a server without the feature rejects them, as [Group columns](#group-columns) says.

The client opens one level at a time. It does not ask for the rows of a group it has not expanded. A block request names the group columns and a path into them, and the reply is either the groups at that level or, at the innermost level, the leaf rows.

### Request fields

| Field | Meaning |
| --- | --- |
| `groupColumns` | The columns to group by, outermost first. Each MUST be a visible column. |
| `groupKeys` | The group values on the way down, one per level already opened. `[]` asks for the outermost level. A value is a scalar of the column's type, or `null` for the group of empty cells. |
| `aggregates` | Optional. Items of `{ "colKey": "qty", "fn": "sum" }`. |

The level asked for is `groupKeys.length`.

- When `groupKeys.length` is less than `groupColumns.length`, the reply holds the groups of `groupColumns[groupKeys.length]` inside the group named by the path.
- When it is equal, the reply holds the leaf rows of that innermost group, as an ungrouped reply does.
- When it is greater, or `groupKeys` is not an array, or a value has the wrong JSON type for its column, the server answers `400 bad_request`. So does a `groupKeys` that is not empty when `groupColumns` is empty. An empty string is not a valid text group key, because empty cells form the `null` group.
- A path that names no group is not an error. The reply is empty, with `totalRows: 0`. Another client may have just removed that group.

`aggregates` items have a column key and a function: `sum`, `avg`, `min`, `max` or `count`. `sum` and `avg` need a `number` column. `min` and `max` need a `number` or `date` column. `count` takes any column and counts cells that are not empty. A column MAY appear once. Anything else is a `400 bad_request`. A server ignores `aggregates` when the request asks for leaf rows.

### Group objects

When the request asks for a group level, the reply carries `groups` and `rows` is `[]`. A group object has:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `key` | scalar or `null` | yes | The group value. Cells that are `null`, or `""` in a text column, form one group with key `null`. Other values are compared exactly, so `"Open"` and `"open"` are two groups. |
| `count` | integer | yes | The number of leaf rows under the group that pass the filters and search. Always at least `1`. |
| `aggregates` | object | no | One entry per requested item, by column key. `null` where no cell was eligible. Present when the request had `aggregates`. |

Only groups with at least one passing row are listed.

```json
{
  "type": "blockResponse",
  "table": "orders",
  "startRow": 0,
  "endRow": 100,
  "totalRows": 3,
  "seq": 1042,
  "rows": [],
  "groups": [
    { "key": "Acme", "count": 12, "aggregates": { "total": 1830.5 } },
    { "key": "Borealis", "count": 7, "aggregates": { "total": 902 } },
    { "key": null, "count": 2, "aggregates": { "total": null } }
  ]
}
```

### Totals, order and paging at each level

- `totalRows` is the number of items at the level asked for: groups at a group level, leaf rows at the innermost level. It is the number the client pages through with `startRow` and `endRow`, and `limits.maxBlockSize` applies to the slice at every level.
- Filters and quick search apply at every level, with the rules above, before rows are grouped. A group's `count` is the number of leaf rows under it that pass them. A group none of whose rows pass is absent.
- Groups at a level are ordered by the first `sortModel` item whose `colKey` is the group column of that level, in its direction and with its `nullsPosition`. With no such item they are ascending, with the `null` group last. The ordering is the one in [Sorting](#sorting). Groups that tie after case folding are ordered by their exact values by code point, so the order is total.
- Sort items on other columns order the leaf rows only, and apply at the innermost level. Ties keep natural order, as always.
- The rows, groups, counts and `seq` of one reply MUST come from one consistent read, as for flat blocks.

### Pushed changes and group counts

Change events are the same with or without grouping. A client that holds grouped data keeps it current like this:

- An `add` or `remove` entry changes the count of every group on the path of the row, one per level, and can create or remove a group. The client marks the groups on that path stale, from the outermost level down to the leaf rows.
- An `update` entry that changes a group column moves a row from one path to another. The client marks both paths stale.
- An `update` entry that changes a column used by an aggregate, a filter or the search, or a column of the sort, can change counts, aggregates or order. The client marks the affected paths stale, or all of them when it cannot tell which.
- A `move` entry changes nothing at a group level. It can reorder leaf rows when the sort is empty.
- A stale group keeps showing its old counts and rows until the client asks again. The server needs no special handling.

## Pivot (optional)

A server that supports it sets `features.pivot: true`. The server groups the rows, spreads the values of the pivot columns over new columns and aggregates each cell. The grid then shows a pivot of data it never holds. A server without it answers a request with `pivot` with `400 bad_request`, and a client leaves the pivot to the grid, which pivots the rows it holds.

Request fields. `pivot` is an object:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `rowColumns` | array of column keys | yes | The columns the rows are grouped by, outermost first. May be empty. |
| `pivotColumns` | array of column keys | yes | The columns whose values become columns of the answer. May be empty. |
| `valueColumns` | array of items | yes | At least one `{ "colKey": "qty", "fn": "sum" }`. The functions and the column types they take are those of [aggregates](#request-fields), and the same pair may appear once. |
| `rowTotals` | boolean | no | Add a column for each value that totals it across the pivot columns. Default `false`. |
| `sortColumns` | `"asc"` or `"desc"` | no | The order of the columns the pivot makes. Default `"asc"`. |
| `grandTotal` | boolean | no | Ask for the grand total row, in `pivotGrandTotal` of the reply. Default `false`. |
| `filters` | array of items | no | Each `{ "colKey": "status", "values": ["closed", "(Blank)"] }`. Keeps the rows whose label in that text column is listed, where `(Blank)` is an empty cell. At most 1000 values, and a column that is not text is `400 bad_request`. The rows are filtered before they are pivoted, so totals follow. |
| `rowSubtotals` | `"top"` or `"bottom"` | no | Add a subtotal row for each group of rows, above (`"top"`) or below (`"bottom"`) the rows of the group. Only with `features.pivotSubtotals`, else `400 bad_request`. Any other value is `400 bad_request`. See [Subtotals](#subtotals). |

A pivot request has `groupColumns: []` and no `groupKeys` or `aggregates`, else `400 bad_request`. Every column named MUST be visible, and none is named twice in one list. A bad `fn`, a function on a column type that does not take it, or an empty `valueColumns` is `400 bad_request`. Filters and quick search apply to the rows before they are pivoted, and `startRow` and `endRow` page the pivoted rows.

How the answer is made:

- There is one pivoted row for each combination of values of `rowColumns` among the rows that pass. An empty cell, which is `null`, or `""` in a text column, is the value `null`. With no `rowColumns` there is one row, if any row passes.
- There is one column for each combination of values of `pivotColumns`, and each `valueColumns` item. Combinations are ordered by their values, each compared as in [Sorting](#sorting) with `null` last, and reversed for `"desc"`, with `null` still last. Within a combination the columns follow `valueColumns`. With no `pivotColumns` there is one combination, the empty one. With `rowTotals`, the total columns come last, in `valueColumns` order.
- A cell is the function over the value column's cells of the rows that have that row combination and that pivot combination. It is `null` when no row has both. A total is the function over every row with that row combination.
- Rows are ordered by the sort items in turn, then by the values of `rowColumns` in order, ascending, with `null` last. A sort item names a row column or a key of a column the pivot made. Any other column is `400 bad_request`.
- A server MAY answer `413 too_large` when the pivot would make too many columns or too many rows. It MUST say how many it allows in the message. It SHOULD decide this from the distinct combinations, before it reads the cells.

The reply is a `blockResponse` with `rows: []`, `totalRows` the number of pivoted rows, and:

| Field | Description |
| --- | --- |
| `pivotRows` | At most `endRow - startRow` objects. Each has one entry for each of `rowColumns`, by column key, and one for each column of `pivotColumns` below, by its `key`. |
| `pivotColumns` | Every column the pivot made, in the order to show them, in every reply, even when `pivotRows` is empty. |
| `pivotGrandTotal` | Only when the request had `grandTotal: true` and some row passes. An object with one entry for each column of `pivotColumns`, by its `key`: the function over every row that passes, for the column's pivot values, and for a total column over every row. `null` where no row has the pivot values. It is not paged: every reply of the pivot carries it. |
| `pivotSubtotalLevels` | Only when the request had `rowSubtotals`. An array of integers with one entry for each of `pivotRows`: `0` for a row of the pivot, and `k` for the subtotal of the rows that share the first `k` row columns. |

A column object has `key` (string, unique in the reply, otherwise for the server to choose), `title` (string), `groupHeader` (string or array of strings, optional, a header over it), `valueColumn` (column key), `fn` (string), `kind` (`"value"` or `"total"`) and `pivotValues` (array of scalars or `null`, one for each of `pivotColumns`, and `[]` for a total).

```json
{
  "type": "blockResponse",
  "table": "orders",
  "startRow": 0,
  "endRow": 50,
  "totalRows": 2,
  "seq": 1042,
  "rows": [],
  "pivotColumns": [
    { "key": "pv:[false]:qty:sum", "title": "false", "groupHeader": ["false"], "valueColumn": "qty", "fn": "sum", "kind": "value", "pivotValues": [false] },
    { "key": "pv:[true]:qty:sum", "title": "true", "groupHeader": ["true"], "valueColumn": "qty", "fn": "sum", "kind": "value", "pivotValues": [true] }
  ],
  "pivotRows": [
    { "status": "closed", "pv:[false]:qty:sum": 150, "pv:[true]:qty:sum": 225 },
    { "status": null, "pv:[false]:qty:sum": 150, "pv:[true]:qty:sum": null }
  ]
}
```

### Subtotals

A server that sets `features.pivotSubtotals` takes `rowSubtotals` in the pivot. With fewer than two `rowColumns` it adds no rows, and the reply has `pivotSubtotalLevels` with every entry `0`.

- For each leading part of the row columns, from one column up to all but the last, the server adds one subtotal row for each combination of values of that part among the rows that pass. A subtotal row has those values in its row columns and `null` in the others. Its other cells follow the rules above, taken over every row that has those values, so an `avg` is the average of the rows and not of the averages of the groups below it. Total columns work the same way.
- The rows form a tree. A subtotal row comes before the rows of its group for `"top"` and after them for `"bottom"`.
- Siblings, the groups and rows that share a parent, are ordered by the sort items in turn, then by the value of their row column, ascending, with `null` last. A sort item on a row column applies only to the siblings that differ in that column. A sort item on a column the pivot made compares the cells of the siblings, which for a group are its subtotal row's cells.
- Subtotal rows count in `totalRows`, and `startRow` and `endRow` page the whole list.
- The grand total is the same with or without subtotals.

Pivoted rows have no key or version, because they are not rows of the table. They cannot be edited. Pushed changes are the same as ever, and any of them can change any cell, so a client with a pivot on show reads it again. The server needs no special handling.

## Viewport (optional)

A server that supports it sets `features.viewport: true`. Without it, a client follows every change to the table, and a table with many rows and few on show wastes most of what it receives. With it, a client tells the server which rows it has on show, and the server leaves out the changes the window does not need. A server without it answers a `viewport` message with `400 bad_request`, and the client follows every change as before.

The client sends `viewport` to set, move or clear its window:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"viewport"` | yes | |
| `table` | string | yes | MUST match the path. |
| `clientId` | string | yes | The client's id, as in a mutation. |
| `requestId` | string | no | Up to 64 characters. Over a WebSocket, the server repeats it in the `viewportAck` or the `error` that answers this message. A client sends it so a late reply to a message that timed out cannot be taken for the reply to another. A server that does not know it ignores it. |
| `window` | object or `null` | yes | `null` clears the viewport. Otherwise the fields `startRow`, `endRow`, `sortModel`, `filters` and `quickSearch` of a `blockRequest`, with the same rules, `limits.maxBlockSize` included. |

The server reads the window once, as for a `blockRequest` with no group columns, and answers `viewportAck` with `table`, `clientId`, `seq` (the `seq` of that read), and `window` (as sent). It keeps the keys of the rows in the window and the row count, as read. A new `viewport` for the same client replaces the old. A server forgets a viewport after a fixture reset and after a long time with no request from the client. A request that is not valid is `400 bad_request`, and leaves the old viewport as it was.

Over a WebSocket the client MAY send the same `viewport` message as a text frame on the socket, and the server answers on the socket with `viewportAck`. Replies come in the order the messages were sent. When the message has a `requestId`, the server MUST repeat it in the `requestId` field of the `viewportAck`, and of the `error` for that message, and a client matches replies by it and drops a reply whose id it no longer waits for. A reply with no `requestId` answers the oldest message still waiting. A message that is not valid is answered with an `error` message that has no `mutationId`, and the socket stays open. A server that supports `viewport` and WebSocket SHOULD accept it there. A client falls back to `POST` while no socket is open.

From then on, the server narrows the events it sends to that client, whether in a `changes` reply, over SSE or over a WebSocket. The client is named by the `clientId` of the `changes` or events request, or the `subscribe` message.

- An event with a `seq` up to the one in the `viewportAck` is not narrowed. Neither is an event made by the client's own mutation.
- Of any other event, only entries are kept for a row that is in the window as the server recorded it, or is in it now. The server reads the window again for this. The rest are dropped. The event itself stays, with `entries: []` when none are left, so the client's sequence stays unbroken.
- The event carries `shifted: true` when the keys now in the window, in order, or the row count, differ from those recorded. Then the client reads the window again, and sends a new `viewport`. Without that, every later event would be marked.

A client that cannot tell which of its blocks the server is watching MUST treat the rest as out of date: when it moves its window, it marks stale the blocks that left it, and reads them again when they come back. It MAY send `viewport` after every block it reads, and a moment after the last of a run, so the server sees one window for blocks that were read together.

```json
{ "type": "viewport", "table": "orders", "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44",
  "window": { "startRow": 100, "endRow": 160, "sortModel": [], "filters": [], "quickSearch": "" } }
```

## Writing: the mutation

A client sends its edits as a mutation: an envelope around an ordered list of operations.

### mutation

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"mutation"` | yes | |
| `table` | string | yes | |
| `clientId` | string | yes | Client id. |
| `mutationId` | string | yes | Unique per client id and table. |
| `operations` | array of operations | yes | 1 to `limits.maxOperations` items, applied in order. |

Every operation has an `op` field. The four operations:

**`set`**: change one cell. Maps onto `CellMutation` in `spreadsheet-engine.ts`: `key` is `rowId`, `column` is `colKey`, `before` and `value` are `before` and `after`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `op` | `"set"` | yes | |
| `key` | string | yes | Row key, or a temporary key created earlier in this mutation. |
| `column` | string | yes | Column key. |
| `value` | scalar or `null` | yes | New value. |
| `before` | scalar or `null` | yes | The value the client showed before the edit. |
| `baseVersion` | integer | yes | The row version the client held when the edit was made. |

**`add`**: create a row.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `op` | `"add"` | yes | |
| `key` | string | yes | The client key, or a temporary key when `temporary` is `true`. |
| `temporary` | boolean | no | Default `false`. `true` asks the server to assign the real key. |
| `values` | object | yes | Column key to value. May be `{}`. Columns left out get the server's default, which is `null` unless the table says otherwise. |
| `afterKey` | string or `null` | no | Position hint in natural order. Absent: at the end. `null`: at the start. A key: straight after that row. An unknown key: at the end. A hint never causes a rejection. |

**`remove`**: delete a row.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `op` | `"remove"` | yes | |
| `key` | string | yes | Row key, or a temporary key created earlier in this mutation. |
| `baseVersion` | integer | no | When given, the row's version must equal it. When absent, the remove is unconditional. |

**`move`**: change a row's place in natural order.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `op` | `"move"` | yes | |
| `key` | string | yes | Row key, or a temporary key created earlier in this mutation. |
| `afterKey` | string or `null` | yes | `null`: to the start. A key: straight after that row. |
| `baseVersion` | integer | no | When given, the row's version must equal it. |

The engine's `moveRow(fromRowId, toRowId)` and `addIndex` are positions in the client's list. A client converts them to `afterKey` before sending: the key of the row that will sit directly before the moved or added row, or `null` for the first place.

```json
{
  "type": "mutation",
  "table": "orders",
  "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44",
  "mutationId": "17",
  "operations": [
    { "op": "set", "key": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e", "column": "total", "value": 260, "before": 240, "baseVersion": 3 },
    { "op": "add", "key": "tmp:1", "temporary": true, "values": { "customer": "Acme East", "total": 75 }, "afterKey": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e" },
    { "op": "set", "key": "tmp:1", "column": "shipped", "value": true, "before": false, "baseVersion": 1 },
    { "op": "move", "key": "c9f0f895-fb98-4b91-a2c4-6a1e8d1e5f27", "afterKey": null },
    { "op": "remove", "key": "45c48cce-2e2d-4fbd-a5e2-5a6b1f0d9c33", "baseVersion": 2 }
  ]
}
```

### How the server applies a mutation

The server processes the mutations of one table one at a time, in the order it receives them. For each mutation:

1. If the table, client id and mutation id match a stored result, return that result unchanged and stop. See [Idempotent replay](#idempotent-replay).
2. Check the envelope: `type`, `table`, `clientId` and `mutationId` in the formats under [Identifier formats](#identifier-formats), and `operations` as a non-empty array of objects within `limits.maxOperations`. A failure here is a request error (`400 bad_request` or `413 too_large`). Nothing is applied or stored.
3. Apply the operations in order. Each is accepted or rejected on its own. A rejected operation changes nothing, and later operations still run. They see the effects of the earlier accepted ones.
4. If at least one operation was accepted, assign the next `seq` and record one `change` event holding the accepted operations.
5. Store the result under the table, client id and mutation id.
6. Steps 3 to 5 commit together, or not at all. A server that fails part way MUST roll back and answer `500 internal`, leaving no trace of the mutation, so a resend applies it cleanly.
7. Return the `mutationResult`. The change event is committed before the result is sent, so a client that polls after the reply always sees it.

Checks per operation, in this order. The first that fails decides the error code.

| # | Check | Applies to | Error code |
| --- | --- | --- | --- |
| 1 | `op` is one of the four, and every required field is present with the right JSON type. | all | `bad_request` |
| 2 | Every column key named is a visible column. | `set`, `add` | `bad_request` |
| 3 | The key is well formed. On an `add`, a temporary key starts with `tmp:` and a non-temporary key does not. On `set`, `remove` and `move`, a key that starts with `tmp:` is well formed, and if no accepted `add` earlier in the mutation created it, the operation fails check 5 with `unknown_row`. `temporary` matches `keyMode`: `true` is refused by `"client"` tables, `false` by `"server"` tables. A temporary key is not reused within the mutation. `afterKey` on a `move` is not the moved key. | all | `bad_request` |
| 4 | The caller may make this change: the row is not withheld from them and every column named is `editable`. | all | `forbidden` |
| 5 | The row exists. For `move`, the `afterKey` row exists too, when not `null`. | `set`, `remove`, `move` | `unknown_row` |
| 6 | No row has this key, and no removed row ever had it. | `add` with a client key | `duplicate_key` |
| 7 | Every value suits its column type, nullability and the server's own rules. | `set`, `add` | `validation_failed` |
| 8 | The version check below. | `set`, `remove` and `move` with `baseVersion` | `version_conflict` |

### The version check

For `set`, conflict detection is per field:

- If the row's current version equals `baseVersion`, accept.
- Otherwise, if the cell's current value equals `before`, accept. The row moved on, but not in this column.
- Otherwise, reject with `version_conflict`.

So two people editing different columns of one row both succeed, and a client that edits one cell twice in one mutation needs no special handling: the second `set` has the first one's value as `before`.

For `remove` and `move` with `baseVersion`, the row's current version MUST equal `baseVersion`. There is no per-field fallback.

### Effects of an accepted operation

| Operation | Effect |
| --- | --- |
| `set` | The cell takes `value`, or a normalised form of it chosen by the server, such as trimmed text. The version goes up by 1. A `set` to the value already held still counts. |
| `add` | The row is created with version `1` at the place the hint gives. Under a temporary key, the server picks a fresh real key that does not start with `tmp:`. Later operations in the same mutation may use the temporary key in `key` or `afterKey`. It then means the real key. |
| `remove` | The row is deleted. Its key is retired and MUST NOT be accepted again. The server keeps a record of removed keys, and a later `add` with a retired key is rejected with `duplicate_key`. Only a fixture reset clears the record. History expiry does not. Every removed key is retired, whether the client or the server chose it and however briefly the row existed, and a server never issues a retired key for a temporary add. |
| `move` | The row moves in natural order. The version goes up by 1. |

A temporary key means something only inside the mutation that creates it. Later operations that use the temporary key of an `add` that was rejected fail with `unknown_row`. So do operations that use a temporary key no `add` in the mutation created. The checks still run in order, so such an operation that also names a read-only column fails check 4 with `forbidden` first.

## Mutation results

### mutationResult

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"mutationResult"` | yes | |
| `table` | string | yes | |
| `clientId` | string | yes | Echoes the mutation. |
| `mutationId` | string | yes | Echoes the mutation. |
| `seq` | integer or `null` | yes | The `seq` of the change this mutation produced, or `null` when every operation was rejected. |
| `results` | array of result objects | yes | One per operation, in the same order. |

Result object:

| Field | Type | Present when | Description |
| --- | --- | --- | --- |
| `index` | integer | always | Position of the operation, from `0`. |
| `op` | string | always | Echoes the operation's `op`. |
| `status` | `"applied"` or `"rejected"` | always | |
| `key` | string | always | The real key for an applied temporary `add`. Otherwise the key the operation gave. |
| `tempKey` | string | the operation was an `add` with `temporary: true` | The temporary key. |
| `version` | integer | applied `set`, `add` or `move` | The row's version after this operation. |
| `value` | scalar or `null` | applied `set` | The value as stored. |
| `values` | object | applied `add` | Every visible column of the new row as stored, defaults included. |
| `afterKey` | string or `null` | applied `add` or `move` | The key of the row now directly before it in natural order, or `null` if it is first. |
| `error` | object | rejected | `code`, a string from the closed list below; `message`, a string for people; `column`, a string, optional, the column at fault. |
| `current` | object | rejected with `version_conflict` | The row now: `version` (integer) and `values` (object, every visible column). |

```json
{
  "type": "mutationResult",
  "table": "orders",
  "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44",
  "mutationId": "17",
  "seq": 1043,
  "results": [
    {
      "index": 0, "op": "set", "status": "rejected", "key": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e",
      "error": { "code": "version_conflict", "message": "total was changed by someone else", "column": "total" },
      "current": { "version": 4, "values": { "customer": "Acme North", "total": 255, "shipped": false, "due": "2026-12-01" } }
    },
    {
      "index": 1, "op": "add", "status": "applied", "key": "9001", "tempKey": "tmp:1", "version": 1,
      "values": { "customer": "Acme East", "total": 75, "shipped": false, "due": null },
      "afterKey": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e"
    },
    { "index": 2, "op": "set", "status": "applied", "key": "9001", "version": 2, "value": true },
    { "index": 3, "op": "move", "status": "applied", "key": "c9f0f895-fb98-4b91-a2c4-6a1e8d1e5f27", "version": 2, "afterKey": null },
    { "index": 4, "op": "remove", "status": "applied", "key": "45c48cce-2e2d-4fbd-a5e2-5a6b1f0d9c33" }
  ]
}
```

### Operation error codes

This list is closed. A server MUST NOT send any other code in a result.

| Code | Meaning | What the client does |
| --- | --- | --- |
| `version_conflict` | The row or field changed since `baseVersion`. | Restore the confirmed value from `current`, take `current.version`, then apply the commit policy. Last write wins: send a new `set` with `before` and `baseVersion` from `current`. Ask the user: show both values and wait. For `remove` and `move`, restore the row and tell the user. |
| `unknown_row` | The row, or the `afterKey` row of a `move`, does not exist. | Drop the pending change. If the row itself is gone, remove it locally. Tell the user when the change came from them. |
| `validation_failed` | A value broke a type, nullability or server rule. | Restore the confirmed value, or remove the pending added row. Show `message` on the cell. Do not resend. |
| `forbidden` | The caller may not make this change. | Restore as for `validation_failed`. Do not resend. |
| `bad_request` | The operation was malformed. A client bug. | Restore as for `validation_failed`. Log it. Do not resend. |
| `duplicate_key` | An `add` used a client key that already exists. | Remove the pending row. The client MAY retry once in a new mutation with a fresh key. |

## Pushed changes

Each accepted mutation becomes one `change` event. The server sends it to every client following the table, including the one that sent the mutation. Changes made outside the protocol, such as by a back-office job, are also change events.

### change

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"change"` | yes | |
| `table` | string | yes | |
| `seq` | integer | yes | This change's sequence number. |
| `clientId` | string or `null` | yes | The client that sent the mutation. `null` for changes made outside the protocol. |
| `mutationId` | string or `null` | yes | The mutation. `null` when `clientId` is `null`. |
| `at` | string | no | When the server accepted it, RFC 3339 in UTC, such as `2026-12-10T14:03:22.118Z`. |
| `entries` | array of entries | yes | At least one. For a protocol mutation, one per accepted operation, in operation order. |
| `shifted` | `true` | no | Only for a client with a [viewport](#viewport-optional). The window shows other rows now, or the row count moved, so the client should read the window again. |

Entry, by `kind`:

| `kind` | Fields | Description |
| --- | --- | --- |
| `"update"` | `key` (string), `version` (integer), `fields` (object, one or more column key to new value) | Cells changed. Only changed columns are listed, so conflicts can be judged per field. An accepted `set` gives one entry with one field. |
| `"add"` | `key` (string), `version` (integer), `values` (object, every column), `afterKey` (string or `null`), `tempKey` (string, only when the add used a temporary key) | A row was created. |
| `"remove"` | `key` (string) | A row was deleted. |
| `"move"` | `key` (string), `version` (integer), `afterKey` (string or `null`) | A row moved in natural order. |

`values` and `fields` list only the columns the receiving client may see. An entry that is left with nothing to show a client is dropped for that client. A change with no entries left is still delivered, with `entries: []`, so the client's sequence stays unbroken. This is the one case where `entries` may be empty.

```json
{
  "type": "change",
  "table": "orders",
  "seq": 1043,
  "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44",
  "mutationId": "17",
  "at": "2026-12-10T14:03:22.118Z",
  "entries": [
    { "kind": "add", "key": "9001", "tempKey": "tmp:1", "version": 1, "values": { "customer": "Acme East", "total": 75, "shipped": false, "due": null }, "afterKey": "8f14e45f-ceea-467a-9575-0a6f2d5b3c1e" },
    { "kind": "update", "key": "9001", "version": 2, "fields": { "shipped": true } },
    { "kind": "move", "key": "c9f0f895-fb98-4b91-a2c4-6a1e8d1e5f27", "version": 2, "afterKey": null },
    { "kind": "remove", "key": "45c48cce-2e2d-4fbd-a5e2-5a6b1f0d9c33" }
  ]
}
```

### Applying a change on the client

A client applies change events in `seq` order, each exactly once. Within an event, it applies entries in order:

- `update`: if it holds the row and `version` is greater than the version it holds, set each listed field's confirmed value and take the new version. If it holds an older or equal version, skip the entry. If it does not hold the row, skip it.
- `add`: if it already holds the row with an equal or greater version, skip. Otherwise insert or replace it.
- `remove`: remove the row if held.
- `move`: as `update`, but reposition the row in natural order.

The version test makes stale entries harmless. A block fetched later than the client's last applied `seq` already holds newer rows, and older entries for those rows are then skipped.

Echo suppression: when `clientId` is the client's own id, the event confirms one of its own mutations. The client takes the new versions, marks the matching pending changes confirmed if the result has not already done so, and does not flash cells, record undo steps or raise change events for it.

In the server-side row model the client holds only some blocks. An `update` to a loaded row is applied in place when none of its `fields` is a column used by the current `sortModel`, `filters` or `quickSearch`. Otherwise the row may now sort elsewhere or no longer pass the filters, so the client still shows the new values but marks every loaded block stale. An `update` to a row that is not loaded is skipped when no filter or search is active. With a filter or search active the row may have just come into the result, so the client marks every loaded block stale if any of its `fields` is a filtered or searched column. An `add` or `remove` shifts every later row and may or may not pass the current filters, and a `move` changes natural order, so for these the client marks the affected blocks stale too. A `move` needs this only when `sortModel` is empty. Stale blocks are refetched when next in view, and the corrected `totalRows` comes from the next block response.

## Ordering, gaps and resync

### Changes since a sequence number

Every server answers "the changes after sequence number N". The reply is a `changes` message or a `reset` message.

`changes`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"changes"` | yes | |
| `table` | string | yes | |
| `since` | integer | yes | Echoes N. |
| `seq` | integer | yes | The `seq` of the last event in `events`, or `since` when `events` is empty. The client's next `since`. |
| `events` | array of `change` | yes | Events `since + 1`, `since + 2`, ... with no gaps, at most `limit` of them. |
| `hasMore` | boolean | yes | `true` when more events exist after `seq`. The client asks again at once. |

```json
{
  "type": "changes",
  "table": "orders",
  "since": 1042,
  "seq": 1043,
  "hasMore": false,
  "events": [
    {
      "type": "change", "table": "orders", "seq": 1043,
      "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44", "mutationId": "17",
      "at": "2026-12-10T14:03:22.118Z",
      "entries": [ { "kind": "update", "key": "9001", "version": 2, "fields": { "shipped": true } } ]
    }
  ]
}
```

### History and reset

The server keeps recent change events. It MUST keep at least the most recent 1000, or all of them if there are fewer, except that a fixture reset discards history. The smallest N the server can answer from history is its `retainedFrom`. It is not sent, but it decides the reply:

| Case | Reply |
| --- | --- |
| `retainedFrom <= N <= seq` | `changes`. |
| `N < retainedFrom` | `reset` with reason `"expired"`. |
| `N > seq` | `reset` with reason `"ahead"`. The client holds state from a history this server does not have. |

`reset`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"reset"` | yes | |
| `table` | string | yes | |
| `seq` | integer | yes | The current sequence number. |
| `reason` | `"expired"` or `"ahead"` | yes | |

```json
{ "type": "reset", "table": "orders", "seq": 2210, "reason": "expired" }
```

On `reset` the client:

1. Drops every cached row and block.
2. Keeps its unsent and in-flight mutations. They are still sent, or resent with the same mutation id, and their results decide them.
3. Reloads: fetches `tableInfo` or the visible blocks again.
4. Sets its last applied `seq` to the lowest `seq` among the `blockResponse` messages it keeps from the reload, or to that of `tableInfo` if it fetched no blocks, and follows changes from there. Events up to a block's own `seq` are already in that block. Replaying them is harmless: the version test in [Applying a change](#applying-a-change-on-the-client) skips stale `update`, `add` and `move` entries, a `remove` of a row that is not held does nothing, and a retired key can never come back as a different row.
5. Puts its pending optimistic values back on top of the reloaded rows.

### Gap detection

A client tracks `lastSeq`, the last `seq` it applied. For every event that arrives by any route:

- `seq <= lastSeq`: a duplicate. Ignore it.
- `seq == lastSeq + 1`: apply it and set `lastSeq = seq`.
- `seq > lastSeq + 1`: a gap. Hold the event, ask for changes since `lastSeq` over HTTP, apply what comes back, then continue.

A `heartbeat` whose `seq` is greater than `lastSeq` also means a gap.

The `seq` in a `mutationResult` does not move `lastSeq`. Other clients' events may sit between `lastSeq` and it. The client gets its own event through the change stream like everyone else's.

### Starting and reconnecting

On start the client fetches `tableInfo` and its first blocks, sets `lastSeq` as in step 4 above, and follows changes from there by its chosen binding.

When a request fails or a push connection drops, the client retries with backoff: wait 1 second, then double after each further failure up to 30 seconds, each wait varied randomly by up to 20 percent either way. After a successful reply the wait goes back to 1 second. On reconnecting it resumes from `lastSeq`. A `429` or `503` with a `Retry-After` header sets the next wait to at least that many seconds.

## Idempotent replay

- The server MUST store each mutation's result under its table, client id and mutation id, in the same commit as its effects.
- It MUST keep stored results for at least 24 hours, except that a fixture reset clears them.
- When a mutation arrives whose table, client id and mutation id match a stored result, the server MUST return the stored `mutationResult` with the same field values, including `seq` and every result, with HTTP status `200`. It MUST NOT apply any operation again, record a new change or move `seq`. It does not compare the operations with the original.
- The same mutation id from a different client id is a different mutation.
- A request refused at the envelope stage stores nothing, so a corrected resend is processed normally.
- Because mutations of one table are processed one at a time, a duplicate that arrives while the original is still running waits for it and then finds the stored result.

The client keeps at most one mutation in flight per table. Edits made meanwhile queue up and go out together in the next mutation. When a reply is lost, the client resends the same mutation, with the same mutation id and operations, until it gets a `mutationResult` or a request error other than `429`, `500` or `503`. Only then does it send the next one. Before sending a queued operation it replaces any temporary key that the last result mapped to a real key.

## Client behaviour

This section gathers what a client does. The `@cobalt-grid/sync` package (roadmap item 3.11) follows it.

- **Pending values.** For a cell with an unconfirmed edit, the client keeps two values: the confirmed server value and the pending value it shows. Pushed changes update the confirmed value and never overwrite the pending one or an open editor. An applied result makes the pending value confirmed. A rejected one discards it.
- **Edits kept across a restart.** A client that stores its queue resends the mutation in flight unchanged, and only while the server still holds its result. It MAY send a stored, unsent `set` with `baseVersion` `0`, so that `before` alone decides, and SHOULD NOT resend it on its own after `version_conflict`.
- **Pending rows.** A row added locally stays where the user put it, marked pending, until its `add` is applied. Then it takes the real key if it had a temporary one, and moves to its sorted place. A rejected `add` removes the row and shows the reason.
- **Key replacement.** On an applied temporary `add`, the client swaps `tempKey` for `key` in place, keeping selection, expansion, pending edits and undo history attached (roadmap item 3.4).
- **Undo.** Pushed changes do not enter the undo stack. Undo sends a new `set` whose `before` is the value being undone and whose `value` is the earlier value. If it is rejected with `version_conflict`, the undo step is dropped and the user is told.
- **Strict keys.** A live grid MUST NOT use positional keys such as `row-N`. Every row has a key from the server or from the client's own generator.
- **Polling interval.** Without long polling, a client SHOULD poll every 2 seconds while visible and MAY slow down while hidden. With long polling, it polls again as soon as a reply arrives.

## Presence (optional)

Presence is optional. A server that supports it sets `features.presence: true`. Presence is not sequenced, not stored in history and not covered by idempotency. Clients MUST work without it.

### presence

Sent by a client:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"presence"` | yes | |
| `table` | string | yes | |
| `clientId` | string | yes | |
| `cell` | object or `null` | yes | `key` (string) and `column` (string) of the active cell, or `null` when the client has no active cell or is leaving. |

Sent by the server, with these fields added:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `user` | object | yes | `id` (string) and `name` (string), taken from the server's own authentication. Never copied from the client. |
| `at` | string | yes | When the server received it, RFC 3339 in UTC. |

```json
{
  "type": "presence",
  "table": "orders",
  "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44",
  "cell": { "key": "9001", "column": "total" },
  "user": { "id": "u-118", "name": "Dana Kerr" },
  "at": "2026-12-10T14:03:25.004Z"
}
```

### presenceList

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"presenceList"` | yes | |
| `table` | string | yes | |
| `entries` | array of server `presence` messages | yes | Every live entry except the caller's own client id. |

```json
{
  "type": "presenceList",
  "table": "orders",
  "entries": [
    { "type": "presence", "table": "orders", "clientId": "a71c", "cell": { "key": "9001", "column": "customer" }, "user": { "id": "u-204", "name": "Sam Ortiz" }, "at": "2026-12-10T14:03:20.551Z" }
  ]
}
```

A client resends its presence when its active cell changes and at least every 15 seconds while it has one. The server drops an entry 30 seconds after it was last received, or at once when `cell` is `null`.

## Request errors

A request error means the whole request failed and nothing was applied. It is carried by an `error` message.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"error"` | yes | |
| `code` | string | yes | From the closed list below. |
| `message` | string | yes | For people. |
| `mutationId` | string | no | WebSocket only: the mutation this error answers. |
| `requestId` | string | no | WebSocket only: the `requestId` of the `viewport` message this error answers, when it had one. |

```json
{ "type": "error", "code": "too_large", "message": "endRow - startRow is 1000; maxBlockSize is 500" }
```

| Code | HTTP status | Meaning | What the client does |
| --- | --- | --- | --- |
| `bad_request` | 400 | Malformed request: bad JSON, missing or wrong fields, unknown column, operator not allowed, bad query parameter. | Do not retry. Report a bug. |
| `unsupported_version` | 400 | The `Cobalt-Protocol` header names a version the server does not speak. | Do not retry. |
| `unauthorized` | 401 | No valid credentials. | Re-authenticate, then retry. |
| `forbidden` | 403 | The caller may not use this table at all. | Do not retry. |
| `not_found` | 404 | Unknown table or path. | Do not retry. |
| `too_large` | 413 | A block, mutation or body over the limits. | Split and retry. |
| `rate_limited` | 429 | Too many requests. | Retry after `Retry-After`. |
| `internal` | 500 | Server failure. Nothing was applied. | Retry with backoff, mutations with the same id. |
| `unavailable` | 503 | Temporarily unavailable. | Retry after `Retry-After`, or with backoff. |

## Binding: HTTP with polling

Every server MUST implement this binding. It needs no long-lived process, so it runs on plain PHP hosting.

### Base URL and paths

`{base}` is a URL prefix chosen by the server owner, without a trailing slash, such as `https://example.com/grid` or `https://example.com/grid/index.php`. `{table}` is a table name. Row keys never appear in paths.

| Method | Path | Request body | Success reply |
| --- | --- | --- | --- |
| `GET` | `{base}/tables/{table}` | none | `200` `tableInfo` |
| `POST` | `{base}/tables/{table}/blocks` | `blockRequest` | `200` `blockResponse` |
| `POST` | `{base}/tables/{table}/mutations` | `mutation` | `200` `mutationResult` |
| `GET` | `{base}/tables/{table}/changes?since={N}&wait={S}&limit={L}` | none | `200` `changes` or `reset` |
| `GET` | `{base}/tables/{table}/presence?clientId={id}` | none | `200` `presenceList`. `clientId` is required and is the caller's client id, so the server can leave the caller's own entry out. Missing or malformed: `400 bad_request`. Only with `features.presence`. |
| `POST` | `{base}/tables/{table}/presence` | client `presence` | `200` `presenceList`. Only with `features.presence`. |
| `POST` | `{base}/tables/{table}/viewport` | `viewport` | `200` `viewportAck`. Only with `features.viewport`. A server without it answers `400 bad_request`. |
| `POST` | `{base}/conformance/reset` | none, or `{}` | `200` `resetDone`. Test servers only. See [The fixture](#the-fixture). |

A method a path does not support gets `405` with an `error` of code `bad_request` and an `Allow` header.

### Query parameters for changes

| Parameter | Required | Description |
| --- | --- | --- |
| `since` | yes | Integer `>= 0`. Missing or invalid: `400 bad_request`. |
| `wait` | no | Integer seconds `>= 0`, default `0`. Invalid: `400 bad_request`. Values above `limits.maxWait` are treated as `limits.maxWait`. |
| `limit` | no | Integer `>= 1`, default and cap `limits.maxChanges`. Invalid: `400 bad_request`. |
| `clientId` | no | The caller's client id, as in a mutation. It names the client for a [viewport](#viewport-optional). A server without `features.viewport` ignores it. One with it answers `400 bad_request` for a value that is not a valid client id. |

Long polling: when `wait` is greater than `0` and there are no events after `since`, the server holds the request until an event arrives or `wait` seconds pass, then replies. An empty `events` array after the full wait is a normal reply. A server with `features.longPoll: false` has `limits.maxWait: 0` and answers at once. A `reset` is never delayed. When a held request wakes, for any reason, the server checks `since` against its history again, exactly as for a new request. If a fixture reset or history expiry happened during the wait, the reply is a `reset`, not `changes`.

### Headers

Requests:

| Header | Rule |
| --- | --- |
| `Cobalt-Protocol: 1` | Clients MUST send it. A server MUST treat a request without it as version 1 and answer any value other than `1` with `400 unsupported_version`. |
| `Content-Type: application/json` | Required on `POST` with a body. A charset parameter is allowed and MUST be `utf-8` if given. Anything else gets `415` with an `error` of code `bad_request`. |
| `Accept: application/json` | Clients SHOULD send it. |
| `Authorization` | As the server requires. The scheme is outside this protocol. Cookies are equally valid. |

Replies:

| Header | Rule |
| --- | --- |
| `Content-Type: application/json; charset=utf-8` | On every JSON reply, errors included. |
| `Cache-Control: no-store` | On every reply. |
| `Retry-After: {seconds}` | On `429`, and SHOULD be on `503`. |

A server that serves browsers from another origin MUST answer CORS preflight requests and allow the `Cobalt-Protocol`, `Content-Type` and `Authorization` request headers.

### Status codes

| Status | When |
| --- | --- |
| `200` | Success. This includes a `mutationResult` in which some or all operations were rejected, a replayed mutation, and a `reset`. |
| `400` | `bad_request` or `unsupported_version`. |
| `401` | `unauthorized`. |
| `403` | `forbidden`. |
| `404` | `not_found`. |
| `405` | Method not allowed, code `bad_request`. |
| `413` | `too_large`. |
| `415` | Wrong content type, code `bad_request`. |
| `429` | `rate_limited`. |
| `500` | `internal`. |
| `503` | `unavailable`. |

Every reply other than `200` carries an `error` message as its body.

### A full exchange

```text
POST /grid/tables/orders/mutations HTTP/1.1
Host: example.com
Cobalt-Protocol: 1
Content-Type: application/json
Accept: application/json
Authorization: Bearer eyJhbGciOi...

{"type":"mutation","table":"orders","clientId":"3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44","mutationId":"18","operations":[{"op":"set","key":"9001","column":"total","value":80,"before":75,"baseVersion":2}]}

HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"type":"mutationResult","table":"orders","clientId":"3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44","mutationId":"18","seq":1044,"results":[{"index":0,"op":"set","status":"applied","key":"9001","version":3,"value":80}]}
```

```text
GET /grid/tables/orders/changes?since=1043&wait=25 HTTP/1.1
Host: example.com
Cobalt-Protocol: 1
Accept: application/json

HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"type":"changes","table":"orders","since":1043,"seq":1044,"hasMore":false,"events":[{"type":"change","table":"orders","seq":1044,"clientId":"3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44","mutationId":"18","entries":[{"kind":"update","key":"9001","version":3,"fields":{"total":80}}]}]}
```

## Binding: Server-Sent Events (optional)

A server that supports it sets `features.sse: true`. SSE only delivers changes. Reads, mutations and presence updates still use the HTTP binding.

### Request

```text
GET {base}/tables/{table}/events?since={N}
Accept: text/event-stream
```

- `clientId` is optional, as for `changes`, and names the client for a [viewport](#viewport-optional). For a WebSocket, the `clientId` of `subscribe` does the same.
- `since` is required, as for `changes`, unless a `Last-Event-ID` header is present. When both are present, `Last-Event-ID` wins. Browsers send it on automatic reconnect.
- Errors before the stream starts use the HTTP status codes and `error` bodies of the HTTP binding.
- `Cobalt-Protocol` is not sent, because `EventSource` cannot set headers. Servers MUST NOT require it here.
- `EventSource` cannot set `Authorization` either. Servers authenticate this request by cookie, or by a token in a `token` query parameter, and MUST apply the same checks as for the HTTP binding. Query strings are written to server, proxy and browser logs, so this token MUST NOT be the caller's long-lived credential. It MUST be issued for this purpose, expire within 60 seconds, and be accepted once.

### Reply

Status `200` with headers `Content-Type: text/event-stream`, `Cache-Control: no-store`, and SHOULD include `X-Accel-Buffering: no`.

The server first sends `retry: 3000`. It then sends every event after `since` in order, then live events as they happen. Each SSE event's `data` is one JSON message on one line.

| SSE `event` | SSE `id` | `data` |
| --- | --- | --- |
| `change` | the change's `seq` | a `change` message |
| `reset` | none | a `reset` message. The server then closes the stream. |
| `heartbeat` | none | a `heartbeat` message |
| `presence` | none | a server `presence` message. Only with `features.presence`. |

```text
retry: 3000

event: change
id: 1044
data: {"type":"change","table":"orders","seq":1044,"clientId":"3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44","mutationId":"18","entries":[{"kind":"update","key":"9001","version":3,"fields":{"total":80}}]}

event: heartbeat
data: {"type":"heartbeat","seq":1044}

```

### heartbeat

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"heartbeat"` | yes | |
| `seq` | integer | yes | The table's current sequence number. |

The server sends a heartbeat at least every 25 seconds when nothing else was sent. A client that receives nothing for 60 seconds closes the stream and reconnects from `lastSeq`. After a `reset` event the client closes its `EventSource`, reloads as described under [History and reset](#history-and-reset), and opens a new one with the new `since`. It does not let the browser reconnect on its own, since that would send the old `Last-Event-ID`.

A server MAY close the stream at any time, for example to recycle a PHP worker. The client reconnects from `lastSeq`.

## Binding: WebSocket (optional)

A server that supports it sets `features.websocket: true`. The WebSocket carries changes, mutations and presence. Reads always use the HTTP binding.

### Connection

```text
GET {base}/tables/{table}/socket
Upgrade: websocket
Sec-WebSocket-Protocol: cobalt-grid.v1
```

- The URL uses `ws://` or `wss://` in place of `http://` or `https://`.
- The client MUST offer the subprotocol `cobalt-grid.v1`. The server MUST select it, and MUST refuse the handshake with `400` and an `error` body if it is not offered. The subprotocol takes the place of the `Cobalt-Protocol` header.
- Authentication is as for SSE: cookie or a `token` query parameter, with the same checks as HTTP.
- Each WebSocket text frame holds exactly one JSON message. Binary frames are not used.

### Messages

| Direction | Message | Notes |
| --- | --- | --- |
| client to server | `subscribe` | Starts, or restarts, the change stream. |
| client to server | `mutation` | As over HTTP. |
| client to server | client `presence` | Only with `features.presence`. |
| server to client | `change` | |
| server to client | `reset` | The stream stops until the client subscribes again. The socket stays open. |
| server to client | `heartbeat` | At least every 25 seconds when nothing else was sent. |
| server to client | `mutationResult` | One per `mutation`, matched by `mutationId`. |
| server to client | `error` | Envelope errors for a mutation, with `mutationId`. |
| server to client | server `presence` | Only with `features.presence`. |

`subscribe`:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"subscribe"` | yes | |
| `table` | string | yes | MUST match the path. |
| `clientId` | string | yes | |
| `since` | integer | yes | As for `changes`. |

```json
{ "type": "subscribe", "table": "orders", "clientId": "3b0e7d6a-51f2-4c55-9d0e-2a1f6c9b8e44", "since": 1043 }
```

The server answers a `subscribe` with every event after `since` in order, then live events, or with a single `reset` when `since` is out of range. A later `subscribe` on the same socket replaces the earlier one. Mutations may be sent before or without a `subscribe`.

A mutation over WebSocket follows every rule for mutations, including idempotency. A request error for it is sent as an `error` with the same codes and its `mutationId`, and the socket stays open.

### Closing

| Close code | When |
| --- | --- |
| `1000` | Normal close. |
| `1011` | Server failure. |
| `4400` | A frame that is not JSON, or a message with a missing or unknown `type`. |
| `4401` | Credentials missing or expired. |
| `4403` | The caller may not use this table. |
| `4404` | Unknown table. |
| `4429` | Rate limited. |
| `1009` | A frame over the server's size cap. |

A client that receives nothing, heartbeats included, for 60 seconds closes the socket and reconnects. After any close other than `4400`, `4403` or `4404`, the client reconnects with backoff and subscribes from `lastSeq`. A client that does not get a `mutationResult` before the socket closes resends the mutation after reconnecting, or over HTTP.

## Security requirements

The protocol takes sorts, filters, searches and edits from the browser. Treat every field as hostile. A server:

1. MUST authenticate every request in every binding, including SSE and WebSocket, before reading or writing.
2. MUST authorise per table, per row and per column. Rows a caller may not see are left out of `totalRows`, blocks and change events. When a change makes a row visible to a caller who could not see it before, that caller's change event carries it as an `add` entry with the whole row. When a change hides a row from a caller, that caller's event carries a `remove` entry. Presence entries for rows or columns a caller may not see are left out of that caller's `presenceList` and pushed presence. Columns a caller may not see are left out of `tableInfo`, `values`, `fields` and `current`. A `set`, `add`, `remove` or `move` the caller may not make is rejected with `forbidden`. The rules for rejecting are in [Authorisation details](#authorisation-details).
3. MUST check every column key in `sortModel`, `filters`, `groupColumns`, `aggregates`, `set` and `add` against an allow-list of the table's visible columns, and every operator against the operator table for that column's type, before building a query. Column keys MUST NOT be pasted into SQL. Map them to known column names.
4. MUST pass every value from the client, filter values, search tokens, cell values and keys, to the database as a bound parameter. Strings built from client input MUST NOT be concatenated into SQL. When translating `contains`, `startsWith` and `endsWith` to `LIKE`, escape `%`, `_` and the escape character in the value.
5. MUST enforce `limits.maxBlockSize` and `limits.maxOperations`, and SHOULD cap request bodies, for example at 1 MiB, with `413 too_large`. The cap applies while the body is read, so a body sent in chunks without a length is stopped too. It also applies to each WebSocket frame, which the server closes with `1009`.
6. SHOULD rate limit per user and per client id, answering `429 rate_limited` with `Retry-After`. It SHOULD also count failed sign-ins per address and refuse that address for the rest of the window, so credentials and tokens cannot be guessed. Over WebSocket, a mutation over the limit gets an `error` with `rate_limited` and its `mutationId`. The socket stays open. A connection over the limit is closed with `4429`.
7. MUST validate every cell value against the column type and its own business rules. The client's validation is a convenience, not a control.
8. MUST NOT enable `regex` unless patterns run in a matcher with a time limit or with linear-time matching, because a crafted pattern can hang a backtracking engine.
9. MUST take presence identity from its own authentication, never from the message.
10. MUST NOT expose `{base}/conformance/reset` outside a test deployment.
11. MUST NOT reveal internal details, such as SQL text or stack traces, in `message` fields.
12. MUST redact the `token` query parameter of the SSE and WebSocket bindings from its logs where it can, and MUST meet the token rules in the SSE binding.

### Authorisation details

These rules close gaps that a first implementation tends to leave open.

- **A hidden row does not exist.** A `set`, `remove` or `move` on a row the caller may not read, and a `move` whose `afterKey` names such a row, is rejected with `unknown_row`, exactly as for a key that is not there. `forbidden` is for a row the caller can see but may not change. Answering `forbidden` for a hidden row would confirm that it exists.
- **A hidden column is an unknown column.** A `set` or `add` that names a column the caller may not read is rejected with `bad_request`, as for a column that does not exist. The same holds for `sortModel`, `filters` and `groupColumns`. A column the caller may read but not edit is rejected with `forbidden`, and `tableInfo` lists it with `editable: false`. Quick search looks only at columns the caller may read.
- **Check the row before and after.** A write rule that looks only at the stored row lets a caller set a field that hands the row to someone else, or add a row they may not own. The server SHOULD apply its write rule to the row as it is and, for a `set`, as it would become. For an `add` it applies the rule to the new row.
- **A caller may hide a row from themselves.** When a `set` makes a row invisible to its own caller, that caller gets a `remove` entry like anyone else.
- **Entries are rewritten per caller.** For each stored entry the server compares the row as it was and as it became. Visible before and after: the entry as it is, with hidden columns removed. Hidden before and visible after: an `add` with the whole visible row and the row's current `version`. Visible before and hidden after: a `remove`. Hidden both times: no entry. A `move` or `add` carries the key of the nearest row before it that the caller may see, or `null`, never the key of a hidden row. This holds for `mutationResult` entries too.
- **History needs the old row.** To rewrite an entry later, the server keeps the row as it was and as it became with the stored event, and never sends that copy. An event stored before row rules were switched on has no copy, so it is dropped for every caller.
- **A result belongs to its caller.** A stored `mutationResult` is built from the caller's view of the table. A second caller who sends the same client id and mutation id MUST NOT receive it. The server answers `403 forbidden`.
- **Tokens need a fresh one per connection.** A token is accepted once, so the browser's own `EventSource` reconnect, which repeats the old URL, fails with `401`. A client that authenticates by token closes the `EventSource` on error, asks the server for a new token and opens a new stream from `lastSeq`. How the server issues a token is outside this protocol. It MUST give the token only to a caller who is already authenticated, bind it to that caller, and honour it only on the SSE and WebSocket paths.
- **Row rules cost time.** A rule written as code cannot be part of the database query. A server that applies it by reading every matching row and filtering is correct but slow on large tables. Express the rule as a condition in the query when the table is large.

### Threat model

| Who | What they can do | What stops them |
| --- | --- | --- |
| Anyone on the network | Send requests without credentials, guess tokens or ids, flood the server. | Authentication on every route and binding (1), single-use tokens that expire (12), rate limits and body caps (5, 6). |
| A signed-in caller reading too much | Ask for rows or columns they may not see by paging, sorting, filtering, searching or grouping on hidden columns, or by reading the change stream. | Per-row and per-column rules on blocks, totals, events and results (2), allow-lists for column keys (3). |
| A signed-in caller writing too much | Edit a column they may only read, change or remove another owner's row, add a row for another owner, hand a row over, or replay another caller's mutation id. | Write rules checked before and after (2), `unknown_row` for hidden rows, results bound to their caller. |
| A caller sending hostile values | Crafted keys, operators, values or patterns aimed at the database or the matcher. | Bound parameters, operator tables, value validation, no `regex` without a time limit (3, 4, 7, 8). |
| A caller watching for side channels | Infer that hidden activity happened. | Not stopped. See below. |
| Someone with access to logs, proxies or browser history | Read a long-lived credential from a URL. | Short-lived single-use tokens and log redaction (12). |

What the protocol does not hide:

- **Sequence numbers.** Every caller sees every `seq`, so a caller can tell that something happened that they cannot see. A change event for a hidden row arrives with `entries: []`. Heartbeats and `tableInfo` carry the table's `seq`.
- **Client ids.** Events carry the sending client's id and mutation id. They are not secrets. Do not use them as credentials.
- **Timing.** A search or sort over hidden rows may take longer. A server that must close this channel has to do its own work.
- **Unique keys.** An `add` with a client key that is held by a hidden row, or by a retired row, is rejected with `duplicate_key`. That reveals that the key was used. Use server keys, or per-owner key prefixes, where that matters.

Out of scope: a compromised server, a compromised database, stolen long-lived credentials, and denial of service by a large number of clients that a single process cannot absorb. Put the last one with a proxy or network provider.

## Conformance

A conformance test kit checks a server through its base URL using only the HTTP binding. It is configured with the base URL and any headers it must add, such as `Authorization`. The credentials MUST give full access to the fixture table.

### The fixture

A server under test MUST expose this table and the reset endpoint.

**Table name:** `cg_conformance`. `keyMode`: `"both"`.

**Columns,** in this order:

| Key | Type | Nullable | Editable | Sortable | Filterable | Searchable | Validation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `name` | text | yes | yes | yes | yes | yes | At most 200 characters. |
| `qty` | number | yes | yes | yes | yes | no | A whole number from `-1000000000` to `1000000000`. |
| `amount` | number | yes | yes | yes | yes | no | Any finite number. |
| `active` | boolean | yes | yes | yes | yes | no | |
| `due` | date | yes | yes | yes | yes | no | A real calendar date. |
| `status` | text | yes | yes | yes | yes | yes | `"open"`, `"closed"`, `"held"` or `null`. |
| `code` | text | yes | no | yes | yes | yes | Read-only. `null` on rows added by `add`. |

Every column not given in an `add` defaults to `null`. A value of the wrong JSON type for its column fails validation.

**Seed rows.** 50 rows, for `i` from 1 to 50, in natural order by `i`. `p(i)` is `i` as three digits with leading zeros, so `p(7)` is `007`.

| Field | Value |
| --- | --- |
| key | `"r" + p(i)`, so `r001` to `r050` |
| version | `1` |
| `name` | `"ROW " + p(i)` when `i` is a multiple of 5, otherwise `"Row " + p(i)` |
| `qty` | `i` |
| `amount` | `i * 2.5` |
| `active` | `true` when `i` is odd, otherwise `false` |
| `due` | `"2026-03-"` followed by `((i - 1) mod 28) + 1` as two digits |
| `status` | `null` when `i` is a multiple of 10; otherwise `"open"` when `i mod 3` is 0, `"closed"` when 1, `"held"` when 2 |
| `code` | `"C-" + p(i)` |

So `r010` is `{ "name": "ROW 010", "qty": 10, "amount": 25, "active": false, "due": "2026-03-10", "status": null, "code": "C-010" }`. The seed holds 15 `open`, 15 `closed`, 15 `held` and 5 `null` statuses.

**Reset endpoint.** `POST {base}/conformance/reset`, with no body or `{}`. In one step it:

- restores `cg_conformance` to exactly the seed rows, at version `1`, in seed order;
- raises `seq` by exactly 1, without recording a change event. `seq` never goes down;
- discards all history, so `retainedFrom` becomes the new `seq`. Every client that followed the table before the reset holds a lower number and gets a `reset`;
- clears the record of removed keys;
- clears stored mutation results and presence for the table.

It replies `200`:

```json
{ "type": "resetDone", "table": "cg_conformance", "seq": 314 }
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `type` | `"resetDone"` | yes | |
| `table` | `"cg_conformance"` | yes | |
| `seq` | integer | yes | The sequence number after the reset, one more than before it. |

The fixture's limits are at least the protocol minimums: `maxBlockSize`, `maxOperations` and `maxChanges` each at least `100`.

### Checklist

Each line is a MUST that the kit tests. The kit calls the reset endpoint before each numbered test, and uses a fresh client id per test. `S` is the `seq` from that reset. A block request with no other details means `sortModel: []`, `filters: []`, `quickSearch: ""`, `groupColumns: []`. "Keys" means the row keys in reply order.

**Fixture and discovery**

1. `POST {base}/conformance/reset` returns `200` with a `resetDone` whose `table` is `cg_conformance` and whose `seq` is an integer.
2. `GET {base}/tables/cg_conformance` returns `200` with a `tableInfo` that has `protocol: 1`, `keyMode: "both"`, `seq` equal to `S`, and `columns` equal to the fixture columns, in order, with the types and flags in the fixture table.
3. `tableInfo.limits.maxBlockSize`, `maxOperations` and `maxChanges` are each at least `100`. `maxWait` is between `0` and `30`. `features` has the five booleans, and `grouping`, `viewport` and `pivot` are booleans when present.
4. `GET {base}/tables/no_such_table` returns `404` with an `error` of code `not_found`.
5. A request with `Cobalt-Protocol: 2` returns `400` with an `error` of code `unsupported_version`.
6. A request without a `Cobalt-Protocol` header succeeds as version 1.
7. Every reply in the kit's run, errors included, has `Content-Type` `application/json` and `Cache-Control: no-store`.
8. A `POST` to `/blocks` with `Content-Type: text/plain` returns `415`.

**Reading**

9. Block `0` to `10` returns `totalRows: 50`, `seq: S`, keys `r001` to `r010`, each at version `1`, with `values` exactly as the seed rule gives and exactly the seven column keys.
10. Block `45` to `55` returns keys `r046` to `r050` and `totalRows: 50`.
11. Block `60` to `70` returns `rows: []` and `totalRows: 50`.
12. A block with `endRow <= startRow`, a negative `startRow`, or a non-integer `endRow` returns `400 bad_request`.
13. A block with `endRow - startRow` equal to `maxBlockSize + 1` returns `413 too_large`.
14. A block request whose body `table` differs from the path returns `400 bad_request`. So does one with a missing or wrong `type`.
15. Sort `qty desc`, block `0` to `3`: keys `r050`, `r049`, `r048`.
16. Sort `name asc`, block `0` to `50`: keys `r001` to `r050` in order, showing case-insensitive ordering.
17. Sort `status asc`, block `0` to `50`: keys `r010`, `r020`, `r030`, `r040`, `r050` are the last five, in that order.
18. Sort `status asc` with `nullsPosition: "first"`: the first five keys are `r010`, `r020`, `r030`, `r040`, `r050`.
19. Sort `status desc`: the first three keys are `r003`, `r006`, `r009`, and the last five are the null-status rows in natural order.
20. Sort `status asc` then `qty desc`: the first five keys are `r049`, `r046`, `r043`, `r037`, `r034`.
21. Sort `active asc`, blocks `0` to `25` and `25` to `50` together give each of the 50 keys exactly once, in the same order as block `0` to `50`.
22. Each filter below, block `0` to `50`, gives exactly these keys in natural order, and `totalRows` equal to their count:

    | Filter | Keys |
    | --- | --- |
    | `name contains "row 01"` | `r010` to `r019` (10) |
    | `name contains "ROW 01"`, `caseSensitive: true` | `r010`, `r015` |
    | `status notContains "o"` | the 15 `held` rows |
    | `status equals "OPEN"` | the 15 `open` rows |
    | `status equals "OPEN"`, `caseSensitive: true` | none |
    | `status notEquals "open"` | the 30 `closed` and `held` rows |
    | `name startsWith "row 00"` | `r001` to `r009` |
    | `name endsWith "5"` | `r005`, `r015`, `r025`, `r035`, `r045` |
    | `qty gt 45` | `r046` to `r050` |
    | `qty gte 45` | `r045` to `r050` |
    | `qty lt 3` | `r001`, `r002` |
    | `qty lte 3` | `r001` to `r003` |
    | `qty between 10 and 20` | `r010` to `r020` (11) |
    | `qty between 20 and 10` | `r010` to `r020` (11) |
    | `due between "2026-03-01" and "2026-03-03"` | `r001`, `r002`, `r003`, `r029`, `r030`, `r031` |
    | `due gt "2026-03-27"` | `r028` |
    | `name gt "row 045"` | `r046` to `r050` |
    | `amount equals 25` | `r010` |
    | `active equals true` | the 25 odd rows |
    | `status in ["held", null]` | the 15 `held` rows and the 5 null rows (20) |
    | `status notIn ["held"]` | every row except the `held` rows (35) |
    | `status in []` | none |
    | `status isEmpty` | `r010`, `r020`, `r030`, `r040`, `r050` |
    | `status isNotEmpty` | the other 45 |
    | `status equals "held"` and `qty lt 20` | `r002`, `r005`, `r008`, `r011`, `r014`, `r017` |

23. Quick search `"row 01 held"` gives keys `r011`, `r014`, `r017`. Quick search `"  HELD  "` gives the 15 `held` rows. Quick search `"c-04"` gives `r040` to `r049`. Quick search `"   "` gives all 50.
24. `groupColumns: ["nope"]` returns `400 bad_request`. With `features.grouping` false or absent, each of `groupColumns: ["status"]`, `groupColumns: []` with `groupKeys: ["open"]`, and `aggregates: [{ "colKey": "qty", "fn": "sum" }]` returns `400 bad_request`.
25. A sort or filter on an unknown column, an unknown operator, `contains` on `qty`, `between` on `name`, or `qty equals "10"` each return `400 bad_request`.
26. With `features.regex: false`, a `regex` filter returns `400 bad_request`. With `features.regex: true`, `name regex "^row 0[12]"` gives `r010` to `r029`.

**Writing and results**

27. A mutation of one `set` on `r001` `name` to `"Alpha"`, `before: "Row 001"`, `baseVersion: 1` returns `200`, `seq: S+1`, and a result with `index: 0`, `op: "set"`, `status: "applied"`, `key: "r001"`, `version: 2`, `value: "Alpha"`. Block `0` to `1` then shows `name: "Alpha"`, version `2` and `seq: S+1`. `tableInfo.seq` is `S+1`.
28. With test 27's mutation sent first, a `set` on `r001` `qty` to `7` with `before: 1` and `baseVersion: 1` is applied with `version: 3`. A different field, so no conflict.
29. With test 27's mutation sent first, a `set` on `r001` `name` to `"Beta"` with `before: "Row 001"` and `baseVersion: 1` is rejected with `version_conflict`, `column: "name"`, and `current` holding `version: 2` and every column, `name: "Alpha"` among them.
30. A `set` with `baseVersion: 1` and a stale `before` on an untouched row is still applied, because the version matches.
31. A `set` on key `zzz` is rejected with `unknown_row`.
32. A `set` on `code` is rejected with `forbidden`.
33. A `set` on column `nope` is rejected with `bad_request`.
34. A `set` of `status` to `"done"`, of `qty` to `1.5`, of `qty` to `"3"`, of `due` to `"2026-02-30"`, and of `name` to 201 characters are each rejected with `validation_failed`.
35. A mutation whose every operation is rejected returns `seq: null`. `tableInfo.seq` is unchanged and changes since `S` returns no events.
36. A mutation of a valid `set` followed by an invalid one returns the first applied and the second rejected, with `seq: S+1`. The one event for `S+1` holds exactly one entry.
37. Two `set`s on `r002` in one mutation, on `name` then `qty`, both with `baseVersion: 1`, are applied with versions `2` and `3`.
38. An `add` with key `k-1`, `values: { "name": "New" }` and no `afterKey` is applied with `key: "k-1"`, `version: 1`, `afterKey: "r050"`, and `values` holding all seven columns, `null` except `name`. Block `50` to `51` then returns `k-1` and `totalRows: 51`.
39. An `add` with key `r005` is rejected with `duplicate_key`.
40. An `add` with `afterKey: null` puts the row first in natural order. One with `afterKey: "r010"` puts it at index 10. One with `afterKey: "zzz"` puts it last. Each result's `afterKey` reports the real position.
41. An `add` with `temporary: true` and key `tmp:a` is applied with a `key` that does not start with `tmp:`, and `tempKey: "tmp:a"`. In the same mutation, a following `set` on `tmp:a` `qty` with `before: null` and `baseVersion: 1` is applied to the real key with `version: 2`. The change event's `add` entry carries the real key and `tempKey: "tmp:a"`.
42. An `add` with `temporary: true` and key `x1`, and an `add` with `temporary: false` and key `tmp:x`, are each rejected with `bad_request`.
43. In one mutation, an `add` of `tmp:b` with `status: "bad"`, rejected with `validation_failed`, makes a following `set` on `tmp:b` fail with `unknown_row`.
44. An `add` that gives `code` is rejected with `forbidden`.
45. A `remove` of `r003` is applied. Block `0` to `50` then has `totalRows: 49` and no `r003`. A second `remove` of `r003` in a new mutation is rejected with `unknown_row`.
46. A `remove` of `r004` with `baseVersion: 2` is rejected with `version_conflict`. With `baseVersion: 1` it is applied.
47. A `move` of `r050` with `afterKey: null` is applied with `version: 2` and `afterKey: null`, and block `0` to `1` returns `r050`. A `move` of `r001` with `afterKey: "r005"` leaves `r001` directly after `r005`.
48. A `move` with `afterKey` equal to its own key is rejected with `bad_request`. One with `afterKey: "zzz"` is rejected with `unknown_row`. One of `r006` with `baseVersion: 9` is rejected with `version_conflict`.
49. A mutation with no `mutationId`, with `operations: []`, with `operations` not an array, or with `clientId` `"bad id!"` returns `400 bad_request`, and nothing is applied.
50. A mutation with `maxOperations + 1` operations returns `413 too_large`, and nothing is applied.

**Idempotent replay**

51. Sending the mutation of test 38 a second time with the same client id and mutation id returns `200` and a `mutationResult` deeply equal to the first, field order aside: same `seq`, and `status: "applied"`, not `duplicate_key`. `tableInfo.seq` is unchanged and block `0` to `60` holds `k-1` once.
52. Replaying a mutation whose operations were all rejected returns the same results and `seq: null`.
53. Replaying a mutation with the same mutation id but different operations returns the original result and applies nothing.
54. The same mutation id from a different client id is processed as a new mutation.
55. A mutation refused with `400` can be resent, corrected, with the same mutation id and is then processed.

**Changes and resync**

56. With test 27's mutation sent first, changes since `S` returns `200`, `since: S`, `seq: S+1`, `hasMore: false`, and one event with `seq: S+1`, the kit's `clientId` and `mutationId`, and the entry `{ "kind": "update", "key": "r001", "version": 2, "fields": { "name": "Alpha" } }`.
57. After three mutations, changes since `S` returns events `S+1`, `S+2` and `S+3` in order, each with entries matching its mutation's applied operations in order and `kind` `update`, `add`, `remove` or `move` as fitting.
58. After three mutations, changes since `S` with `limit=1` returns one event with `seq: S+1` and `hasMore: true`. Since `S+1` with `limit=1` returns `S+2`.
59. Changes since the current `seq` with `wait=0` returns `events: []` and `seq` equal to `since` within 2 seconds.
60. Changes since `seq + 1` returns a `reset` with reason `ahead` and the current `seq`.
61. After a mutation and then a fixture reset, changes since the `seq` from before the mutation returns a `reset` with reason `expired`. `tableInfo.seq` after the reset is at least its value before.
62. Changes without `since`, with `since=-1`, with `since=abc`, or with `limit=0` returns `400 bad_request`.
63. If `limits.maxWait` is at least 2, changes since the current `seq` with `wait=2` replies after at least 1.5 and at most 5 seconds with `events: []`. A mutation sent during that wait makes it reply early with that event.
64. The `seq` of a block response read after a mutation equals that mutation's `seq`.
65. A fixture reset raises `seq` by exactly 1: the `seq` in `resetDone` is one more than `tableInfo.seq` read just before. Changes since that earlier `seq`, with no mutation in between, returns a `reset` with reason `expired`.
66. After the `remove` of test 45, an `add` with key `r003` is rejected with `duplicate_key`. After a further fixture reset, `r003` is a seed row again and an `add` with key `k-1` is applied.
67. A `set`, a `remove` and a `move` on key `tmp:zzz`, which no `add` in the mutation created, are each rejected with `unknown_row`.
68. If `limits.maxWait` is at least 2, a fixture reset sent while changes since the current `seq` is held with `wait=2` makes that request reply with a `reset`, not `changes`.

**Grouping** (tests 69 to 83 run only when `features.grouping` is `true`, and the kit reports them as skipped otherwise)

Every request below has `groupKeys: []` unless it says otherwise. A group is written as `key count`. "Natural order" is the seed order.

69. `groupColumns: ["status"]`, block `0` to `10`, returns `totalRows: 4`, `rows: []`, `seq: S`, and `groups` in this order: `closed 15`, `held 15`, `open 15`, `null 5`. No group has an `aggregates` member.
70. With `groupColumns: ["status"]`, sort `status desc` gives the keys `open`, `held`, `closed`, `null`. Sort `status asc` with `nullsPosition: "first"` gives `null`, `closed`, `held`, `open`. Sort `qty desc` leaves the order of test 69.
71. With test 69's request, block `1` to `3` returns the groups `held` and `open` and `totalRows: 4`. Block `10` to `20` returns `groups: []` and `totalRows: 4`.
72. `groupColumns: ["active"]` returns `false 25`, then `true 25`.
73. `groupColumns: ["status"]` with `groupKeys: ["held"]`, block `0` to `50`, returns no `groups` member, `totalRows: 15` and the 15 `held` keys in natural order, each as a row object. With sort `qty desc`, block `0` to `3` returns `r047`, `r044`, `r041`.
74. `groupColumns: ["status"]` with `groupKeys: [null]` returns `totalRows: 5` and keys `r010`, `r020`, `r030`, `r040`, `r050`.
75. `groupColumns: ["status", "active"]` returns the same four groups as test 69. With `groupKeys: ["open"]` it returns `false 7` and `true 8`. With `groupKeys: ["open", true]` it returns `totalRows: 8` and the leaf keys `r003`, `r009`, `r015`, `r021`, `r027`, `r033`, `r039`, `r045`.
76. With `groupColumns: ["status"]` and the filter `active equals true`, the groups are `closed 9`, `held 8`, `open 8`, with no `null` group, and `totalRows: 3`. With `groupKeys: ["held"]` and the same filter, `totalRows` is `8`.
77. With `groupColumns: ["status"]` and quick search `"held"`, the only group is `held 15`.
78. With `groupColumns: ["status"]` and `aggregates` of `qty sum`, `amount max` and `due count`, group `closed` has `aggregates` `{ "qty": 375, "amount": 122.5, "due": 15 }` and group `null` has `{ "qty": 150, "amount": 125, "due": 5 }`. With `aggregates` of `qty avg` and `due min`, group `closed` has `{ "qty": 25, "due": "2026-03-01" }`.
79. Each of these aggregate requests returns `400 bad_request`: an unknown function, `sum` on `name`, `min` on `name`, an unknown column, the same column twice, and `aggregates` that is not an array.
80. Each of these returns `400 bad_request`: `groupKeys` longer than `groupColumns`, `groupKeys` that is not an array, `groupKeys: [5]` for `status`, `groupKeys: [""]` for `status`, and `groupKeys: ["open"]` with `groupColumns: []`.
81. `groupColumns: ["status", "active"]` with `groupKeys: ["nonesuch"]` returns `200` with `groups: []` and `totalRows: 0`. With `groupKeys: ["nonesuch", true]` it returns `rows: []` and `totalRows: 0`.
82. With `groupColumns: ["status"]`, three mutations in turn give these groups. A `set` of `r001` `status` to `"open"`: `closed 14`, `held 15`, `open 16`, `null 5`, `seq: S+1`. Then an `add` of `k-1` with `status` `"held"`: `held 16`, `seq: S+2`. Then a `remove` of `r003`: `open 15`, `seq: S+3`. After each, `groupKeys: ["open"]` returns `totalRows` equal to the `open` count.
83. With `groupColumns: ["status"]`, the `count` of each group equals `totalRows` of the leaf request for its key, and the counts add up to `50`.

**Viewport** (tests 93 to 102 run only when `features.viewport` is `true`, and the kit reports them as skipped otherwise. Test 94 runs only when it is not.)

"The other client" is a second client id. A window is `startRow: 0`, `endRow: 10`, no sort, filters or search unless it says otherwise. Changes are read with `changes?since=S&clientId=<the registered client>`.

93. A `viewport` with a window returns `200` and a `viewportAck` with the `table`, the `clientId` and `seq` equal to `S`.
94. Without the feature, a `viewport` message returns `400 bad_request`.
95. After the window is set, a `set` of `r030` by the other client gives one event with `seq: S+1`, `entries: []` and no `shifted`.
96. A `set` of `r003` by the other client gives one entry for `r003`, an `update` at version `2`, and no `shifted`.
97. With the window sorted by `qty` ascending, a `set` of `r001` `qty` to `999` by the other client gives an event with `shifted: true` and an entry for `r001`.
98. A `remove` of `r003` by the other client gives `shifted: true` and an entry for `r003`. A later `add` of `k-1` gives `shifted: true` and `entries: []`.
99. A `set` of `r030` by the client itself keeps its entry.
100. Changes read without `clientId`, or with another client's, keep the entry for `r030` set by the other client.
101. A `set` made before the window was set is not narrowed. A `viewport` with `window: null` is acknowledged with `window: null`, and a `set` after it is not narrowed.
102. A window with `endRow` of `0`, with a `startRow` of `-1`, with a sort on an unknown column, with a `clientId` of `"bad id!"`, or that is not an object, a body with the wrong `table` or `type`, and `changes?since=0&clientId=bad%20id!` each return `400 bad_request`.

**Pivot** (tests 103 to 120 run only when `features.pivot` is `true`, and the kit reports them as skipped otherwise. Test 112 runs only when it is not. Tests 113 to 115 and 120 also need `features.pivotGrandTotal` and `features.pivotFilters`. Tests 116 to 118 also need `features.pivotSubtotals`, and test 119 runs only when that is not `true`. Test 121 is not a pivot test and every server runs it.)

A pivot request below has `rowColumns: ["status"]`, `pivotColumns: ["active"]`, `valueColumns: [{ "colKey": "qty", "fn": "sum" }]` and `sortColumns: "asc"` unless it says otherwise, with `startRow: 0`, `endRow: 50` and `groupColumns: []`. A cell is written `false, true` for the cells of the columns with `pivotValues` `[false]` and `[true]`.

103. The reply has `rows: []`, `pivotRows`, `pivotColumns`, `totalRows: 4` and `seq: S`. The columns have `pivotValues` `[false]` then `[true]`, each with `valueColumn: "qty"`, `fn: "sum"` and `kind: "value"`, and unique keys. The rows are `closed`, `held`, `open`, `null` by `status`, with cells `150, 225`, `164, 208`, `186, 192` and `150, null`.
104. With `rowTotals: true` and `valueColumns` of `qty sum` then `amount avg`, the columns are `false qty`, `false amount`, `true qty`, `true amount`, then the totals for `qty` and `amount`, with `kind: "total"` and `pivotValues: []`. For `closed`, the totals are `375` and `62.5`.
105. With `pivotColumns: []` there is one column with `pivotValues: []`, and `closed` has `375`. With `rowColumns: []` as well, `totalRows` is `1` and the one cell is `1275`.
106. With the filter `qty lte 10`, the `open` cells are `6, 12`. With quick search `"held"`, the only row is `held`.
107. With sort `status desc` the rows are `open`, `held`, `closed`, `null`. Sorted by the key of the `true` column, descending, they are `closed`, `held`, `open`, `null`. With `sortColumns: "desc"` the columns are `[true]` then `[false]`.
108. With `startRow: 1` and `endRow: 3` the rows are `held` and `open`, and `totalRows` is `4`. With `startRow: 10` and `endRow: 20`, `pivotRows` is `[]`, `pivotColumns` still has both columns, and `totalRows` is `4`.
109. After a `set` of `r001` `qty` to `1001`, the pivot has `seq: S+1`, and the `closed` cell of the `true` column is `1225`.
110. With `pivotColumns: []` and `valueColumns` of `due min`, `due max`, `name count` and `amount avg`, the `closed` cells are `"2026-03-01"`, `"2026-03-28"`, `15` and `62.5`.
111. Each of these returns `400 bad_request`: an unknown row column, `pivotColumns` that is not an array, a row column named twice, an empty `valueColumns`, `sum` on `name`, the function `median`, the same value twice, `sortColumns: "up"`, `rowTotals: "yes"`, a `groupColumns` that is not empty, a sort on `qty`, and a `pivot` that is not an object.
112. Without the feature, a pivot request returns `400 bad_request`.
113. With `grandTotal: true` and `rowTotals: true`, `pivotGrandTotal` has an entry for every column key: `650` for `[false]`, `625` for `[true]` and `1275` for the `qty` total. Without `grandTotal` the reply has no `pivotGrandTotal`.
114. With `filters` of `status` with values `closed` and `(Blank)`, `totalRows` is `2`, the rows are `closed` and `null`, and the grand total of `[false]` is `300` and of `[true]` is `225`.
115. Each of these returns `400 bad_request`: a `grandTotal` that is not a boolean, `filters` that is not an array, a filter on an unknown column, a filter with a value that is not text, and a filter on `qty`.
116. With `rowColumns: ["status", "active"]`, `pivotColumns: []` and `rowSubtotals: "top"`, `totalRows` is `11`. The rows are, by `pivotSubtotalLevels`, `status` and `active`: `1 closed null`, `0 closed false`, `0 closed true`, then the same for `held`, `open`, and `null`, where `null` has only `0 null false`. The `qty` sums are `375, 150, 225`, `372, 164, 208`, `378, 186, 192` and `150, 150`.
117. With `rowSubtotals: "bottom"` each subtotal row follows its group. With `startRow: 1` and `endRow: 4` the rows are the second to fourth of the same list and `totalRows` is `11`. Sorted by the `qty` column descending with `"top"`, the first rows are the `open` subtotal, `open true` and `open false`. Sorted by `status` descending, the subtotal rows are `open`, `held`, `closed`, `null`.
118. With one row column and `rowSubtotals: "top"`, `totalRows` is `4` and `pivotSubtotalLevels` is `[0, 0, 0, 0]`. A `rowSubtotals` of `"up"` or `true` returns `400 bad_request`.
119. Without `features.pivotSubtotals`, a pivot request with `rowSubtotals` returns `400 bad_request`.
120. With `rowColumns: []`, `pivotColumns: []`, `grandTotal: true` and a filter that no row passes, `totalRows` is `0`, `pivotRows` is `[]` and the reply has no `pivotGrandTotal`. Without the filter, `totalRows` is `1` and the grand total is present.
121. After a `set` of `r001` `name` to `U+1F600` and of `r002` `name` to `U+FFFF`, rows with `qty` at most `2` sorted by `name` ascending are `r002` then `r001`, because text is ordered by code point.

## Decisions

These are judgement calls made in writing version 1. Each was picked for being simple to build and test.

- **Per-field conflicts without per-field versions.** A `set` carries `baseVersion` and `before`. If the row version matches, or the field still holds `before`, the edit is accepted. This gives per-field detection while servers store one version per row. A value that changed and changed back is not a conflict, which is the right answer for a spreadsheet.
- **Operations are independent, storage is atomic.** Each operation is accepted or rejected on its own, so one bad cell in a paste does not throw away the rest. The accepted operations, the stored result and the change event commit together, so a server failure never leaves a half-applied mutation behind.
- **Version goes up per operation, not per mutation.** Every entry in a change event then has its own version, and the client's rule is one line: apply when newer.
- **One mutation in flight per client and table.** This keeps a client's edits in order over HTTP, where requests can overtake each other, and means temporary keys never need to cross mutations.
- **Temporary keys start with `tmp:`.** Real keys may not, so the two can never collide and a server can spot a malformed add.
- **Keys are always strings on the wire.** Integer ids are sent as their decimal string, so every language agrees on equality.
- **Last write wins is a client policy, not a server mode.** There is no unconditional `set`. A client that wants last write wins resends with the version from the conflict. Every write the server accepts was made knowing the current value.
- **`seq` never goes down.** A fixture reset discards history instead of restarting the count, and uses up one sequence number itself. Every client that held the table before the reset, even one that was fully up to date, is then below `retainedFrom` and gets a `reset` instead of silently matching a new history. No separate epoch field is needed.
- **Removed keys are retired.** A key is never reused for a different row. Without this, an edit made against a removed row could pass the version check on a new row that happens to share its key and version. The cost is a table of removed keys on the server.
- **Block reads use `POST`.** Filters and sorts are nested structures that do not fit a query string cleanly. The read changes nothing, and every reply carries `Cache-Control: no-store`.
- **HTTP status reflects the request, not the operations.** A mutation with rejected operations is still a `200`. The per-operation results carry the outcome. A `reset` is also a `200`.
- **Grouping is a feature flag, and a server without it refuses.** `features.grouping` is optional and false when absent, so servers written before it stay valid version 1 servers. They MUST answer grouped requests with `400 bad_request` instead of ignoring them, so a client never shows flat rows as if they were grouped. The grid checks the flag and groups client-side when it is off.
- **Groups open one level at a time.** The client asks for the groups of one level, then the groups or rows under the one the user expands. A reply never nests. This keeps every reply the same size as a flat block and makes each level pageable.
- **Group keys are exact values, empty cells are `null`.** Equality is the same as for `equals` with `caseSensitive: true`, and `""` in a text column is empty. One rule for every language, and no separate way to name the group of blanks.
- **`regex` is optional.** SQLite has no regex by default, and patterns can hang a backtracking engine. Servers opt in.
- **`compoundFilter` is not part of version 1.** The grid can build one, and `@cobalt-grid/sync` flattens it into `filters` when it only uses AND, and refuses it when it uses OR.
- **Reads stay on HTTP in every binding.** SSE and WebSocket only add faster delivery of changes, and for WebSocket a way to send mutations. A server can add them without touching the read path.
- **Heartbeats are messages, not transport pings.** Browsers cannot see WebSocket ping frames or SSE comments. A heartbeat with `seq` also lets an idle client spot a missed change.
- **The fixture defines its own expected results.** Every number in the checklist follows from the seed rule, so the kit and the servers need nothing but this page.
- **Viewport and pivot are feature flags, and a server without them refuses.** Like grouping, each is optional and false when absent. A server without one answers its message with `400 bad_request`, so a client never takes flat or unpivoted rows for the real thing, and falls back to what it did before.
- **A viewport narrows entries, not events.** Every `seq` still reaches the client, so gap detection and catch-up work as they did. An event whose entries are all dropped is a few bytes.
- **The server decides what the window needs from the keys it recorded.** Replaying history for every client would cost far more than reading the window once per request. Entries for rows in the window when it was set, or now, are kept, so a row that moves out of view still gets its last update, and `shifted` tells the client to read again.
- **A client re-registers after it reads.** The server compares with the window as it was recorded. Until the client sends the new one, every event after a shift would be marked, so a client sends a `viewport` after each run of block reads.
- **Pivoted rows are not rows.** They have no key or version and cannot be edited, so they sit in `pivotRows` and `rows` stays empty. A client that does not know the field sees no rows, not wrong ones.
- **Pivot column keys belong to the server.** Pivot values can be any scalar, and a column key built from them is easy to get wrong in one language. The server states `pivotValues` for each column, and the client matches columns by those and never parses a key.
