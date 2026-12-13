# Cobalt Grid for Dash

A [Dash](https://dash.plotly.com) component that wraps the `<cobalt-grid>` custom element from [Cobalt Grid](../../README.md). Python code sets `rows`, `columns`, `theme` and the other props, and callbacks read back edits, clicks, sorts, filters and ticked rows.

This is a source example, not a published package. The Python package is built from this folder.

## Build

You need Node 22 or later and Python 3.9 or later with Dash installed.

```sh
npm run build:packages --prefix ../..   # builds @cobalt-grid/web-components
npm install
npm run build                           # webpack, then dash-generate-components
pip install -e .                        # or: pip wheel . --no-deps
```

`npm run build:js` bundles `src/lib` into `cobalt_grid_dash/cobalt_grid_dash.min.js`. It bundles the single-file build of the element and core, so the page loads one file and no chunks. React comes from Dash. `npm run build:backends` runs `dash-generate-components`, which writes `CobaltGrid.py` and the metadata from the prop types in `src/lib/components/CobaltGrid.react.js`.

`@cobalt-grid/web-components` is a `file:` dependency on the packages folder, so the build uses the code in this clone. The package is also on npm, so you can point it at a version number such as `2.0.0`.

## Use

```python
import dash
from dash import Input, Output, html
from cobalt_grid_dash import CobaltGrid

app = dash.Dash(__name__)
app.layout = html.Div([
    CobaltGrid(
        id="grid",
        theme="alpine",
        height="420px",
        editable=True,
        columns=[{"key": "name", "title": "Name"}, {"key": "qty", "title": "Qty", "dataType": "number"}],
        rows=[{"id": 1, "name": "Widgets", "qty": 4}, {"id": 2, "name": "Gadgets", "qty": 9}],
    ),
    html.Pre(id="edit"),
])

@app.callback(Output("edit", "children"), Input("grid", "cellEdit"))
def show(edit):
    return str(edit)
```

`usage/app.py` is the same app.

## Props

| Prop | Direction | What it is |
| --- | --- | --- |
| `rows` | in and out | Rows as plain dicts. After a cell edit, paste, clear, fill, undo or row change the new rows come back as `{id, data}` dicts, and the grid accepts them unchanged. |
| `columns` | in | Column definitions as dicts. Functions cannot cross to the browser, so use the JSON options such as `key`, `title`, `dataType`, `width` and `editable`. |
| `theme`, `height`, `quickSearch`, `pageSize`, `locale`, `currency`, `dir`, `zoom`, `rowHeight` | in | Element attributes. |
| `pagination`, `editable`, `rowSelection`, `contextMenu`, `formulaBar`, `exportMenu`, `undoButtons`, `groupPanel`, `floatingFilters` | in | Flags. |
| `options` | in | Any other attribute of the element by name, such as `{"no-fill-handle": True}`. |
| `cellEdit` | out | The last edited cell, as `{rowId, colKey, value}`. |
| `clickedRow` | out | The last clicked row, as `{rowId, row}`. |
| `sortModel` | out | The chosen sort, as a list of `{colKey, direction}`. |
| `filterState` | out | The chosen filters, as `{quickSearch, filters}`. |
| `selectedRowIds` | out | Keys of the rows ticked in the checkbox column. |

## What it does not do

It wraps the custom element, which has fewer features than the React grid. Cell renderers, editors and other props that are functions cannot be sent from Python. Master-detail and cell templates need a function, so they are not available either. A later version could add named renderers that the JavaScript side maps to functions.

It was run once in Chromium against a Dash app: the grid drew, and a cell edit reached the `cellEdit` callback. The `npm run build` and `pip wheel` steps ran clean. It has no automated test in the repository, because it needs a Python and Node build.

MIT licensed.
