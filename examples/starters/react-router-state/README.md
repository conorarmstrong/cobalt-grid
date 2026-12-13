# react-router-state

The sort, search, a region filter and the page live in the address, through React Router's `useSearchParams`. A reload or a shared link opens the grid in the same view.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

How it fits together:

- Each piece of state is controlled: the value prop comes from the address, and the change callback writes to it.
- The address is parsed in `useMemo` on its text, so the grid gets a new value only when the address changes.
- A change of sort, search or filter drops `page`, so the grid does not stay on a page that no longer exists.
- The updates use `replace`, so Back leaves the page instead of stepping through every click.

What to try:

- Click the ARR header, then reload.
- Go to page 3, then change the sort. The page goes back to 1.
