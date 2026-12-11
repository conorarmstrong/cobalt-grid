---
name: cobalt-grid
description: Use when writing or changing code that uses Cobalt Grid, the MIT TypeScript data grid (@cobalt-grid/react, @cobalt-grid/web-components, @cobalt-grid/vue, @cobalt-grid/core, @cobalt-grid/sync). Covers columns, rows, editing, state, server-side rows, locale and where to look up exact names.
---

# Working with Cobalt Grid

Do not guess a prop, method or type name. Look it up first. A wrong name type-checks only if it happens to exist, and the grid ignores props it does not know.

## Where the truth is

| Question | Read |
| --- | --- |
| A prop, method, event, type or locale key | `docs/API.md`. Search for the exact name. |
| A first working example | `docs/GETTING_STARTED.md` |
| Keys and shortcuts | `docs/KEYBOARD.md` |
| Themes and CSS variables | `docs/THEMING.md` |
| Server render | `docs/SSR.md` |
| Moving from another grid | `docs/MIGRATION_GUIDE.md` |
| Formula functions | `docs/FORMULA_REFERENCE.md` |

If the project has the `@cobalt-grid/mcp` server connected, use its `search_docs`, `get_doc`, `find_api` and `list_docs` tools instead of reading whole files.

## Packages

- `@cobalt-grid/core`: the engine. No DOM, no dependencies. `GridEngine`, `ColumnDef`, `GridRow`, filters, sorting, formulas.
- `@cobalt-grid/react`: `CobaltGrid`, `CobaltGridColumn`, `useCobaltGrid`. Import `@cobalt-grid/react/styles.css` once, or the grid is unstyled.
- `@cobalt-grid/web-components`: the `<cobalt-grid>` element.
- `@cobalt-grid/vue`: a wrapper for the element.
- `@cobalt-grid/sync`: live updates between clients.

## Habits that prevent most bugs

- Keep `rows` and `columns` stable. A new array identity on every render makes the grid reset its rows. Define columns at module level or in `useMemo`.
- Give rows ids: `data.id`, or `getRowId`. Without either, ids follow array position and change when the order changes.
- Options such as `grouping`, `pivot`, `sortModel` and `pagination` set the initial state. They become controlled only when you also pass the matching `onChange` callback.
- The grid needs a height. The default is 540 px.
- Every visible string goes through `localeText`. Never hard code UI text.
- Do not touch `window` or `document` at import or in the first render. The grid renders on the server.
- Do not import the engine's formula, export or workbook modules statically into app start-up code. They load on demand.

## Letting a model drive the grid

- `generateAISchema(columns, rows)` describes the data: columns, types, sample values.
- `generateStateSchema(columns)` is a JSON Schema for the view a model may fill in: sort, filters, search, grouping, hidden columns, paging. Give it to a tool-calling API as the input schema.
- `engine.restoreState(answer)` applies the answer. It checks it again and returns what it dropped in `dropped`. Show or log that list.
- `applyNaturalLanguageQuery(engine, text)` is a small rule-based parser for plain English. It is not a model.

## Before you finish

Run the project's type check and tests. If you added a prop to the grid itself, add it to the tables in `docs/API.md`.
