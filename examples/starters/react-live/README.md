# react-live

Two grids kept in step with `@cobalt-grid/sync`. Edit a cell in one and the other updates.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

The server is a mock inside the page, in `src/mock-server.ts`. It speaks the [live data protocol](../../../docs/PROTOCOL.md) for cell edits only, and adds 120 ms of latency to every call. Each grid has its own `SyncClient` and its own `MockTransport`, so the page behaves like two browsers.

What to try:

- Edit a cell in grid A and watch grid B change.
- Press "Simulate another user" to push a change that neither grid made.

To use a real server, replace `MockTransport` with `HttpTransport`, `SseTransport` or `WebSocketTransport`. See the [sync package README](../../../packages/sync/README.md).
