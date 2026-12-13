# Server-side rendering

The React grid renders on the server with `renderToString`, `renderToPipeableStream` and the Next.js App Router. This page says what the server renders, how the grid hydrates, and how to set it up in Next.js.

Related pages: [Getting started](GETTING_STARTED.md), [API reference](API.md), [Architecture](ARCHITECTURE.md).

## Contents

1. [What the server renders](#what-the-server-renders)
2. [Hydration](#hydration)
3. [Next.js App Router](#nextjs-app-router)
4. [Streaming and Suspense](#streaming-and-suspense)
5. [The server-side row model from a route handler](#the-server-side-row-model-from-a-route-handler)
6. [@cobalt-grid/sync](#cobalt-gridsync)
7. [The custom element](#the-custom-element)

## What the server renders

The server cannot measure the page, so the grid does not wait for a measurement. It renders a fixed starting size and corrects it in the browser.

- The root is a sized container. `height` sets its height. The default is 540 pixels.
- Before the first measurement the grid assumes a viewport of 960 by 420 pixels. It renders the toolbar, the header and the rows that fit in that height, plus the usual overscan. A grid with 10,000 rows sends a first screen of rows, not all of them.
- After hydration the grid measures the real viewport in a layout effect and renders the rows that fit. The server markup and the first client render use the same numbers, so they match.
- Column widths come from the column definitions, `defaultColumnWidth` and the 960 pixel starting width. A flexing column may change width once the real width is known.
- Ids such as the active cell id come from `useId`, so they are the same on the server and in the browser.
- Nothing runs at import time that needs `window`, `document`, `navigator` or `ResizeObserver`. Those are used in effects and event handlers only.

Set `height` to a number or a CSS length you control, and the container never changes size at hydration.

The header and the rows are static markup on the server and in the first client render. The code that makes them live loads after hydration and replaces those nodes without a visible change. Call `await preload()` in the browser before you hydrate if you want it in at the first render. You never need it on the server.

### Grouped and pinned grids

Grouping, pinned columns and pinned rows render on the server as they do in the browser. Group rows follow `grouping.defaultExpanded` and `grouping.expandedGroups`. Pinned columns render with their sticky offsets.

### Formulas

The server does not wait for formulas to load, so it sends `…` in those cells and the browser fills them in. To send results, call `await preload('formulas')` on the server before you render, and in the browser before you hydrate. Do both, or the two renders will not match.

### Server-side row model

A grid with `serverSide` does not call `getRows` during a server render. The server sends the toolbar, the header and loading rows. The browser requests the first block after hydration. The server markup and the first browser render both show the loading state, so they match.

## Hydration

Pass the same props on the server and in the browser. If you build `rows` from `Date.now()`, `Math.random()` or the current locale, compute them once on the server and pass them down. A different `rows` array is the usual cause of a mismatch.

The repository tests this. `packages/react/src/__tests__/ssr.test.tsx` renders a plain grid, a grouped grid, a grid with pinned columns and a server-side grid in a Node environment with no DOM globals. It then hydrates each result in jsdom and fails on any hydration warning.

## Next.js App Router

### The client boundary

The components and hooks in `@cobalt-grid/react` carry `"use client"`, so you can import it from a Server Component and Next.js will treat it as a client component. Props that cross the boundary must be serialisable. Functions such as `renderCell`, `getRowId` and `onCellValueChanged` are not, so put the grid in your own client component:

```tsx
// app/orders/OrdersGrid.tsx
'use client';

import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

type Order = { id: string; customer: string; total: number };

const columns: CobaltGridColumn<Order>[] = [
  { key: 'customer', title: 'Customer' },
  { key: 'total', title: 'Total', dataType: 'currency' },
];

export function OrdersGrid({ rows }: { rows: Order[] }) {
  return <CobaltGrid<Order> rows={rows} columns={columns} height={480} />;
}
```

The Server Component fetches the data and passes plain rows:

```tsx
// app/orders/page.tsx
import { OrdersGrid } from './OrdersGrid';
import { loadOrders } from '@/lib/orders';

export default async function Page() {
  const rows = await loadOrders();
  return <OrdersGrid rows={rows} />;
}
```

Column definitions with functions in them belong in the client component, as above.

### The stylesheet

Import the stylesheet once, in the root layout. It is a plain CSS file with no JavaScript, so it works in a Server Component.

```tsx
// app/layout.tsx
import '@cobalt-grid/react/styles.css';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

Without the stylesheet the server markup has no size limits. The grid caps what it renders, but it will look wrong.

### Themes

`theme` is a prop and renders as a class on the root, so the server markup already has the right theme. Do not switch theme from `window.matchMedia` during the first render. Read the preference in an effect, or from a cookie in a Server Component, and pass it down.

## Streaming and Suspense

The grid is an ordinary client component, so it streams like any other. Wrap the part of the page that loads the data in `Suspense`. The shell sends first, and the grid arrives with its rows when the data is ready.

```tsx
// app/orders/page.tsx
import { Suspense } from 'react';
import { OrdersGrid } from './OrdersGrid';
import { loadOrders } from '@/lib/orders';

async function Orders() {
  const rows = await loadOrders();
  return <OrdersGrid rows={rows} />;
}

export default function Page() {
  return (
    <Suspense fallback={<div style={{ height: 480 }}>Loading orders</div>}>
      <Orders />
    </Suspense>
  );
}
```

Give the fallback the same height as the grid so the page does not jump. React hydrates the grid when its chunk has loaded. Other parts of the page stay interactive while it waits.

To keep the grid out of the server render entirely, load it with `next/dynamic` and `ssr: false` from a client component. You then lose the first screen of rows in the HTML.

## The server-side row model from a route handler

For large tables, pass `serverSide` and let a route handler return blocks. The request is the object described in [Getting started](GETTING_STARTED.md#the-server-side-row-model).

```ts
// app/api/orders/route.ts
import { NextResponse } from 'next/server';
import { queryOrders } from '@/lib/orders';

export async function POST(req: Request) {
  const { startRow, endRow, sortModel, filters, quickSearch } = await req.json();
  // Your query: apply the filters and sort, then return rows [startRow, endRow).
  const { rows, totalRows } = await queryOrders({ startRow, endRow, sortModel, filters, quickSearch });
  return NextResponse.json({ rows, totalRows });
}
```

`totalRows` is the count after filtering. To prototype without a database, use the core `filterRows` and `sortRows` functions as the complete example in [Getting started](GETTING_STARTED.md#the-server-side-row-model) does.

The client component creates the data source once and passes it to the grid:

```tsx
// app/orders/ServerOrdersGrid.tsx
'use client';

import { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import type { ServerDataSource } from '@cobalt-grid/core';

type Order = { id: string; customer: string; total: number };

export function ServerOrdersGrid({ columns }: { columns: CobaltGridColumn<Order>[] }) {
  const serverSide = useMemo<ServerDataSource<Order>>(
    () => ({
      blockSize: 100,
      getRows: async (request) => {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(request),
        });
        if (!res.ok) throw new Error(`Orders request failed with ${res.status}`);
        return res.json();
      },
    }),
    []
  );
  return <CobaltGrid<Order> columns={columns} serverSide={serverSide} height={480} />;
}
```

On the server this grid renders the header and loading rows. The first block is fetched in the browser after hydration. If you need the first block in the HTML, render a plain `rows` grid from the Server Component for the first page and switch to `serverSide` only if you can accept a visible change. The row model does not accept seed data today.

Authenticate the route handler as you would any other. The grid sends whatever the user typed into the filter, so validate `colKey` values against a list of known columns before they reach a query.

## @cobalt-grid/sync

`@cobalt-grid/sync` is safe to import on a server. It reads no browser globals at import time and has no side effects. `fetch`, `EventSource` and `WebSocket` are looked up when a transport connects, and each can be passed in as an option. `packages/sync/src/__tests__/ssr-import.test.ts` imports it with no DOM.

Create a `SyncClient` in the browser, in an effect or in a client component, not during a server render. A server render has no use for a live connection and would open one for every request.

## The custom element

`@cobalt-grid/web-components` can be imported on a server. With no `HTMLElement` the module exports the class over an empty base and registers nothing, so the import does not throw. The element cannot be created or rendered on a server. `packages/web-components/src/__tests__/ssr-import.test.ts` checks this.

Register it in the browser only. In a Next.js client component:

```tsx
'use client';

import { createElement, useEffect } from 'react';

export function WithGridElement() {
  useEffect(() => {
    void import('@cobalt-grid/web-components');
  }, []);
  return createElement('cobalt-grid', { height: '420px' });
}
```

The import registers the tag in the browser. `createElement` avoids a TypeScript error for the unknown tag. The server renders an empty `<cobalt-grid>` tag, and the element fills in after the import. In other frameworks, use a dynamic `import()` inside a browser-only hook such as `onMount` or `ngAfterViewInit`. The custom element has no server rendering of its own. If you need rows in the HTML, use the React grid.
