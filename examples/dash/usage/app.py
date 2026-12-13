"""A minimal Dash app. Run `npm run build` and `pip install -e .` first."""
import dash
from dash import Input, Output, dcc, html

from cobalt_grid_dash import CobaltGrid

app = dash.Dash(__name__)

app.layout = html.Div(
    [
        CobaltGrid(
            id="grid",
            theme="alpine",
            height="420px",
            editable=True,
            columns=[
                {"key": "name", "title": "Name"},
                {"key": "qty", "title": "Qty", "dataType": "number"},
            ],
            rows=[
                {"id": 1, "name": "Widgets", "qty": 4},
                {"id": 2, "name": "Gadgets", "qty": 9},
            ],
        ),
        html.Pre(id="edit"),
    ]
)


@app.callback(Output("edit", "children"), Input("grid", "cellEdit"))
def show_edit(edit):
    return "No edits yet" if edit is None else f"Row {edit['rowId']}, {edit['colKey']} is now {edit['value']}"


if __name__ == "__main__":
    app.run(debug=True)
