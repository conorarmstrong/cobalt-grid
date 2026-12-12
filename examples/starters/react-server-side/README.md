# react-server-side

The server-side row model. The grid asks for blocks of 100 rows as you scroll. Sorting, filtering and search are sent with each request.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

The server is a mock inside the page. It holds 200,000 products and answers each request after 150 ms, using `filterRows(stored, columns, req)` and `sortRows` from `@cobalt-grid/core`. `filterRows` reads the filters, the compound filter and the quick search from the request. To use a real API, replace the body of `fakeServer` with a `fetch` call that returns `{ rows, totalRows }`.

Server-side grids are read-only. See [the server-side row model](../../../docs/GETTING_STARTED.md#the-server-side-row-model) for the request format and limits.
