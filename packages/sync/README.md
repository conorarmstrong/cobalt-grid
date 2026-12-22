# @cobalt-grid/sync

Live data for [Cobalt Grid](../../README.md). It keeps a grid in step with a server that speaks the [live data protocol](../../docs/PROTOCOL.md). Edits show at once and are sent in the background. The server accepts or rejects each one. Changes made by other people arrive in order and are applied to the grid. Its only dependency is `@cobalt-grid/core`, and it works with a `GridEngine` alone, so the React grid and the `<cobalt-grid>` element can both use it.

```ts
import { GridEngine } from '@cobalt-grid/core';
import { HttpTransport, SyncClient } from '@cobalt-grid/sync';

const engine = new GridEngine({ columns, strictRowKeys: true });
const client = new SyncClient({
  table: 'orders',
  engine,
  transport: new HttpTransport({
    baseUrl: 'https://example.com/grid',
    table: 'orders',
    headers: () => ({ Authorization: `Bearer ${getToken()}` }),
  }),
});

await client.start();

// Wire the grid's edit callback to the client.
// With React, pass this as `onCellValueChanged` to `useCobaltGrid`.
const onCellValueChanged = (changes, source) => client.applyLocalChanges(changes, source);
```

## What it does

| Behaviour | How |
| --- | --- |
| Optimistic edits | `applyLocalChanges`, `addRow`, `removeRow` and `moveRow` queue an operation and show the result at once. |
| Client mutation ids | Each mutation gets the next id from a counter: `"1"`, `"2"`, and so on. |
| One in flight | Edits made while a mutation is out queue up and go together in the next one. |
| Acknowledgement | An applied result clears the pending operation. The value the server stored is shown until its change event arrives. |
| Rollback | A rejected operation is removed and the cell shows the confirmed value again. A rejected add removes the row. A rejected remove brings it back. |
| Echo suppression | Your own change events move the confirmed state but raise no `remote` event. |
| Lost replies | A mutation with no answer is resent with the same id. The server returns the stored result and does not apply it twice. |
| Ordering | Events apply in `seq` order, each once. Duplicates are ignored. |
| Gaps | An event that skips ahead, or a heartbeat that is ahead, makes the client ask for the changes since its last applied `seq`. |
| Resync | On a `reset` the client reloads the rows, keeps its queue, and puts pending values back on top. It then follows from the lowest `seq` among the blocks it kept. Replaying older events is harmless. |
| Reconnect | Failed requests and dropped streams retry after 1 second, doubling to 30 seconds, with 20 percent jitter. `Retry-After` is honoured. |
| Temporary keys | For a table with `keyMode: "server"`, `addRow` uses a `tmp:` key. `engine.replaceRowId` swaps in the real key, so selection and the active cell stay on the row. Edits queued behind it follow. |
| Retired keys | A removed key is never added again. The server rejects it with `duplicate_key`, and the client refuses to send it. |

## Local edits

The engine's `onCellValueChanged` delivers `CellMutation[]`: `rowId`, `colKey`, `before` and `after`. The grid has already applied them. `applyLocalChanges` records them and sends them. An edit to a column the server marks read-only is put back at once and reported as a `rejected` event.

Row changes need no wiring. The client listens to the engine's `onRowsChanged` event, so `engine.addRow`, `engine.removeRows`, `engine.moveRow`, `applyTransaction` and a row drag are all sent. The explicit methods do the same and also apply the change to the engine:

```ts
const key = client.addRow({ name: 'New' }, { afterKey: 'r002' });
client.moveRow(key, null); // first place
client.removeRow('r005');
```

Changes the client applies itself carry the event source `cobalt-sync` and are not sent back. A row added straight to the engine under a key the server would not accept, such as any key when `keyMode` is `"server"`, is re-keyed to a temporary key first. `engine.replaceRowId` by the app has no meaning to the server and is ignored. Turn on `strictRowKeys` on the engine so a row can never reach the client without a real key.

Positions are `afterKey` values: the key of the row that will sit directly before it, or `null` for the first place.

Row data in the engine holds one field per protocol column, named by the column key, plus `id` set to the row key. Pass `rowIdField: null` to leave `id` out. Dotted `field` paths are not supported.

## Row keys

Every row has a string key. A table says in `tableInfo.keyMode` how new rows get theirs.

**Client keys, the default.** The browser makes the key when the row is added and the server stores it as given. Nothing is swapped later, so selection, undo and edits queued behind the add need no follow-up. Use this when the key column can hold a UUID or other text. The client calls `generateKey`, which defaults to `crypto.randomUUID()`. Pass your own to use another scheme:

```ts
new SyncClient({ ..., generateKey: () => `ord_${crypto.randomUUID()}` });
```

A key is 1 to 256 characters, must not start with `tmp:`, and is never reused after the row is removed. The `orders` table in `examples/server-node` uses `keyMode: "client"`.

**Temporary keys.** Use these when the database numbers its own rows and cannot hold a text key beside the number. For a table with `keyMode: "server"`, `addRow` gives the row a `tmp:` key. The server stores the row under its own key and returns the mapping. The client then replaces the key in place with `engine.replaceRowId`, and edits queued behind the add follow it. Keys stay strings on the wire, so database id `42` is `"42"`. The `tickets` table in `examples/server-node` uses `keyMode: "server"` and answers each temporary add with the next whole number.

A table with `keyMode: "both"` accepts either way. The client still asks for a client key, so temporary keys are never used on it. The conformance fixture uses `"both"` so the kit can test both paths.

## Conflicts

Two people can edit the same cell. Three things happen.

**An open editor is never overwritten.** A pushed value for the cell being edited is not written. The editor keeps its text, the cell is marked as changed elsewhere, and the engine remembers the new value and version. If the user cancels, the new value is shown. If they commit, the conflict policy decides.

**The policy.** It applies when the user commits over such a value, and when the server answers `version_conflict`.

```ts
new SyncClient({ ... });                        // last-write-wins, the default
new SyncClient({
  ...,
  conflictPolicy: 'ask',
  resolveConflict: ({ mine, theirs, base }) => theirs, // or mine, or a merge
});
```

| Policy | What happens |
| --- | --- |
| `last-write-wins` | The edit is sent again against the latest version, with the server value as `before`. |
| `ask` | `resolveConflict` is called with `key`, `column`, `mine`, `theirs` and `base`, and returns the value to keep. It may return a promise. Returning `theirs` sends nothing. A throw or rejection keeps `theirs` and raises an `error` event. |

`mine` is what the user committed, `theirs` what the server holds, and `base` what the user saw before editing. All three are wire values. A policy of `ask` without `resolveConflict` throws at construction. The older `onConflict` option still decides a `version_conflict` from the server when given.

`ConflictPolicy` is `'last-write-wins' | 'ask'`. `resolveConflict` receives a `ConflictChoice`: `{ key, column, mine, theirs, base }`.

**Per-field checks.** Every `set` carries `before` and `baseVersion`. The server accepts it when the row version matches, or when the cell still holds `before`. Two people editing different columns of one row both succeed, with no policy involved.

**Undo.** Pass the `source` the grid gives to `applyLocalChanges`. For `'undo'` the client turns the mutation round, so the edit sends the earlier value with the undone value as `before`, and a version check. Pushed changes never enter the grid's undo stack. If someone else changed the cell since, the grid drops the step and marks the cell. If the server finds the conflict first, the undo or redo is not sent again. It is reported as a `rejected` event and the cell shows the server value.

## Events

```ts
const off = client.subscribe((e) => {
  if (e.type === 'rejected') toast(e.error.message);
  if (e.type === 'remote') flashCells(e.event);
});
```

| Event | When |
| --- | --- |
| `status` | `idle`, `loading`, `live`, `offline`, `error` or `stopped`. |
| `remote` | A change by someone else was applied. |
| `rejected` | An operation was rejected. Carries the operation, the error and the current row on a conflict. |
| `resync` | The history expired or the client was ahead, and the rows are being reloaded. |
| `invalidate` | Rows held by a server-side row model are out of date. |
| `error` | A failure that needs attention, such as `unauthorized`. After that, fix credentials and call `resume()`. |

When `status` is `offline`, edits are still accepted. The client keeps the queue and resends it, with the same mutation ids, when the connection comes back. By default the queue is held in memory only and a reload loses it. Pass `storage` to keep it, as below. Editing offline for long periods, with merging, is not supported.

## Keeping edits across a reload

Pass a `storage` hook and the client saves its queue, the mutation in flight, its client id and its next mutation id. `start` restores them. There is no storage library: the hook is three functions, each may return a promise, and the data is an opaque string.

```ts
const key = `orders-queue:${userId}`;
const client = new SyncClient({
  table: 'orders',
  engine,
  transport,
  storage: {
    load: () => localStorage.getItem(key),
    save: (data) => localStorage.setItem(key, data),
    clear: () => localStorage.removeItem(key),
  },
});
client.subscribe(onSyncEvent); // before start, which reports what it could not restore
await client.start();
```

Use one key for each table and signed-in user, and clear it at logout. The stored string holds cell values. A mutation is not sent until `save` has settled, so a hook that never settles stops sending.

**Ids.** The client takes the stored client id, even over a `clientId` option, so read `client.clientId` after `start`, for example when making a `PresenceClient`. Mutation ids and temporary keys carry an instance mark, such as `7.3b0e...` and `tmp:2.3b0e...`, so two instances never share one. Restored edits are queued once `start` has read them: `flush` and `pendingCount` do not know of them before.

**A restored edit never replaces a newer value on its own.** This holds under `last-write-wins` too.

| Stored | What happens after the reload |
| --- | --- |
| A cell edit not yet sent | Sent with `baseVersion` 0, so the server takes it only when the cell still holds what the user saw. Otherwise it is reported as `rejected` with `version_conflict`, and not sent again. |
| An add, and later edits to the added row | Sent as they were. |
| A remove or move with a version check | Sent. A changed row rejects it. |
| A remove or move without one, made behind other pending changes to the row | Not sent. Reported as `rejected` with `version_conflict`. |
| The mutation in flight | Sent again with the same client id, mutation id and operations. The server applies it once. A conflict is reported and not resent. |
| The mutation in flight, first sent more than 23 hours ago | Not sent, because the server keeps results for only 24. Each operation is reported as `rejected` with `unconfirmed`: the server may or may not have it. |

With `conflictPolicy: 'ask'` or `onConflict`, a restored conflict goes to your function, as any other does. An answer still waiting at a reload is lost.

**Two tabs on one key.** The newest client owns the key. It restores what the older one had stored, so both may send those edits. A second copy of a cell edit or remove is rejected, but a row added under a temporary key can be added twice. The older client finds out at its next save. It raises an `error` event, takes a new client id, stops saving and carries on in memory. The hook has no lock, so for one writer at a time, hold a Web Lock in your app and only start the client in the tab that has it.

**Failures.** If `load` throws at start, the client leaves storage untouched and works in memory. If a later `load` or `save` throws, it raises `error`, calls `clear` so no stale copy is left, and tries again at the next change. Data that cannot be read, or was written by another format version, raises `error` and is replaced. Data for another table is left alone. No failure drops an edit held in memory.

## Transports

A `Transport` carries the protocol messages. There are three.

| Class | Receives changes by | Notes |
| --- | --- | --- |
| `HttpTransport` | Polling | The baseline. Every server supports it. Long polls when the server allows. |
| `SseTransport` | Server-Sent Events | Reads and mutations use HTTP. A `token` option goes in the query string, because `EventSource` cannot set headers. |
| `WebSocketTransport` | WebSocket | Sends mutations over the socket when it is open, and over HTTP otherwise. Offers the `cobalt-grid.v1` subprotocol. |

Every constructor takes `baseUrl` and `table`. `fetch`, `eventSource` and `webSocket` are injectable, as are the timers, so tests need no network and no real time:

```ts
new SseTransport({ baseUrl, table, fetch: fakeFetch, eventSource: FakeEventSource, timers });
```

## Server-side row model

For a table too large to load, give the engine a data source from the client:

```ts
const client = new SyncClient({ table: 'orders', transport, mode: 'blocks' });
await client.start();
const engine = new GridEngine({ columns, serverSide: client.createServerDataSource() });
client.attachEngine(engine);
```

With the engine attached, loaded rows are updated in place and blocks are marked stale through `updateServerRow` and `markServerBlocksStale`. Stale blocks keep their old rows on screen and refetch when next in view. When the grid groups on the server (`features.grouping`), the data source sends the group columns and the group path. A pushed add, remove or group-column change then marks only the groups on the affected rows' paths stale, through `markServerGroupsStale`. Without it, subscribe to `invalidate` and call `engine.refreshServerSide()` yourself.

Blocks are fetched through the transport. Rows come back with `id` set to the key, and pending edits are laid over them. The client reads the sort, filters and search from each block request and raises `invalidate` only when loaded blocks may be out of date:

| Change | Blocks go stale when |
| --- | --- |
| `update` to a loaded row | A changed field is a column the sort, filters or search use. The new values show at once either way. |
| `update` to a row not loaded | A filter or search is on and a changed field is a filtered or searched column. |
| `add` or `remove` | Always. |
| `move` | The sort model is empty. |

Search uses every column the table marks `searchable`. An `engine` passed in the options works the same as `attachEngine`. An engine without `markServerBlocksStale` gets `refreshServerSide` instead. In this mode `addRow`, `removeRow` and `moveRow` queue the operation but do not touch the engine, and engine row events are not listened to.

### Merging stale marks

After a pushed `add` or `remove`, the client waits `staleMergeMs` (default 100) before it raises `invalidate`. Marks that arrive inside the window join the first one, so a steady stream of inserts costs one refetch for each window and not one for each batch. Pass `staleMergeMs: 0` to raise it at once. Blocks stay stale until the window ends, so a refetch can be up to that much later.

### Viewport

`createServerDataSource({ viewport: true })` tells a server that has `features.viewport` which rows are in view: the start and end row, the sort, the filters and the search. The server then drops the entries for rows outside the window, so an update to a far row sends nothing to read. Every event still arrives, so `seq` has no gap. An event that moves the window or changes the row count says `shifted`, and the client marks its blocks stale. Blocks that leave the window are marked stale too, because no change reaches them, and fetch again when they are next in view. A server without the feature ignores the option.

| Option | Default | What it does |
| --- | --- | --- |
| `viewport` | `false` | Send the window to the server. |
| `viewportDelayMs` | `50` | Milliseconds to wait for more blocks before the window is sent. |

The window costs the server a block read for each client every time a `changes` reply holds new events, and an add that passes the filter still changes the row count and causes a refetch. It helps most with updates to rows outside the window. The Node reference server keeps windows in the memory of one process, at most 2,000, dropped after 10 quiet minutes. Behind several processes, a request that lands on a process without the window gets every change, which is correct but saves nothing. The PHP server has no viewport and answers `400 bad_request`, and the client then follows every change. See decision 6.7 in `docs/DECISIONS.md` for measurements.

## Presence

Presence shows which cell other users are on. It is optional: it needs `features.presence` on the server and does nothing without it.

```ts
import { PresenceClient, SseTransport, SyncClient } from '@cobalt-grid/sync';

const transport = new SseTransport({ baseUrl, table: 'orders' });
const client = new SyncClient({ transport, table: 'orders', engine });
const presence = new PresenceClient({ transport, table: 'orders', clientId: client.clientId, source: client });

presence.subscribe((entries) => setCursors(entries));
presence.start();
presence.setActiveCell({ key: '9001', column: 'total' }); // call this when the active cell changes
```

- Pass `client.clientId` so the server leaves your own entry out, and pass the client as `source` so presence pushed on the change stream arrives. Without a pushing `source` the list is polled every 5 seconds.
- `setActiveCell` sends at once, then at most every 250 ms with the latest cell. The active cell is sent again every 15 seconds while there is one. `null` tells the server there is no active cell.
- `PresenceClientOptions` takes `transport`, `table` and `clientId`, and optionally `source`, `throttleMs`, `resendMs`, `expireMs`, `pollIntervalMs`, `onError`, `timers` and `now`.
- `entries` is a list of `RemotePresence`: `{ clientId, user: { id, name }, cell: { key, column }, at }`. It is a new array only when something changed, so it works with `useSyncExternalStore`.
- An entry that has not been seen for 30 seconds is dropped. The clock is the local one, from when the entry arrived.
- `stop()` sends `null` and clears the list. A failed send is reported to `onError` and not retried, because the next send replaces it.
- `supported` is false when the server has no presence or the transport cannot carry it. `HttpTransport`, `SseTransport` and `WebSocketTransport` all can. The WebSocket transport sends over the open socket and falls back to HTTP.
- The user name comes from the server's own authentication. The grid takes names and colours, so map `entries` to `RemoteCursor` objects for `<CobaltGrid remoteCursors={...} />`. The React package does not depend on this one.

### Presence on the wire

A client sends a `ClientPresence`: `{ type: 'presence', table, clientId, cell }`, with `cell` a `PresenceCell` (`{ key, column }`) or `null`. The server sends a `ServerPresence`, which is a `ClientPresence` plus `user: { id, name }` and `at`. A `PresenceList` is `{ type: 'presenceList', table, entries }`, with `entries` a list of `ServerPresence`.

For grouped blocks, each group in a response is a `WireGroup`: `{ key, count, aggregates? }`.

## Limits

- Natural order only. `rows` mode loads the whole table in natural order and leaves sorting and filtering to the engine.
- The engine's server-side row model has no way to patch one cached row. An update applied in place reaches the client's copy and the next fetch, and shows in the grid when blocks are next refreshed.
- Row ids must be strings.
- The client remembers every key it has seen removed, for as long as it runs.
- Only text, number, boolean and date cells travel. `Date` values are sent as `YYYY-MM-DD` for date columns.

## Tests

Run `npm test` from the repository root. `src/__tests__/reference-server.ts` is an in-memory server that follows the protocol. The server retires removed keys and has a fixture reset that raises `seq` by 1. `convergence.test.ts` drives several clients against it with random edits, row adds, removes and moves, some made on the engine and some through the client, dropped, duplicated and delayed messages, link outages, expired history and fixture resets, then checks every client matches the server. The generator is seeded. A failure names the seed and reproduces on every run. Set `SYNC_SEEDS` and `SYNC_STEPS` to run more, and `SYNC_TRACE=1` for a log of each failing run. Some runs also reload clients over stored queues. `examples/server-node` has a longer soak against that server: `npm run soak`.

MIT licensed.
