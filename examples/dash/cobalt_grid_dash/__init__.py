"""Cobalt Grid as a Dash component."""
from __future__ import print_function as _

import json as _json
import os as _os
import sys as _sys

import dash as _dash

_basepath = _os.path.dirname(__file__)
_filepath = _os.path.abspath(_os.path.join(_basepath, "package-info.json"))
with open(_filepath) as f:
    package = _json.load(f)

package_name = package["name"].replace(" ", "_").replace("-", "_")
__version__ = package["version"]

# Module imports trigger a dash.development import, so this is only done when dash is not the one importing
if not hasattr(_dash, "__plotly_dash") and not hasattr(_dash, "development"):
    print(
        "Dash was not successfully imported. Make sure you don't have a file "
        'named \n"dash.py" in your current directory.',
        file=_sys.stderr,
    )
    _sys.exit(1)

_current_path = _os.path.dirname(_os.path.abspath(__file__))

_this_module = _sys.modules[__name__]

async_resources = []

_js_dist = [
    {
        "relative_package_path": "cobalt_grid_dash.min.js",
        "namespace": package_name,
    },
    {
        "relative_package_path": "cobalt_grid_dash.min.js.map",
        "namespace": package_name,
        "dynamic": True,
    },
]

_css_dist = []

# `dash-generate-components` writes one module per component (CobaltGrid.py) and the metadata the
# registry needs. They are build outputs, so a source checkout has none until `npm run build` runs.
try:
    from .CobaltGrid import CobaltGrid  # noqa: F401
except ImportError:  # pragma: no cover
    CobaltGrid = None

for _component in ("CobaltGrid",):
    _cls = getattr(_this_module, _component, None)
    if _cls is not None:
        setattr(_cls, "_js_dist", _js_dist)
        setattr(_cls, "_css_dist", _css_dist)
