# react-tanstack-query

A grid fed by TanStack Query. `useQuery` loads the rows, and a `useMutation` saves each edit with an optimistic update that rolls back on an error.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`. The mock server is in `src/api.ts`.

How it fits together:

- The grid is in request mode: `onCellEditRequest` is given, so it never writes a user's change itself. The query cache holds the rows and the grid shows what the cache says.
- `onMutate` writes the new value into the cache, so the cell changes at once. `onError` puts the old rows back. `onSettled` fetches the rows again.
- `getRowId` keeps a row's identity when the rows are fetched again, so selection and scroll position stay.

What to try:

- Edit an ARR cell and watch the status line.
- Type a negative ARR. The save fails and the cell goes back.
