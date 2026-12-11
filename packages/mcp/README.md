# @cobalt-grid/mcp

A Model Context Protocol server over stdio. It serves the Cobalt Grid docs and API names to coding assistants. It has no dependencies.

This package is marked private. It is not published and is not in the list of packages that are packed for release. The owner decides whether it ships.

## Run it from a clone

```sh
npx tsc -p packages/mcp
node packages/mcp/dist/cli.js
```

It reads the `docs` folder of the repository, and `skills/cobalt-grid/SKILL.md`. To read another folder, pass `--docs <folder>` or set `COBALT_GRID_DOCS`.

Add it to an assistant that supports MCP servers over stdio:

```json
{
  "mcpServers": {
    "cobalt-grid": {
      "command": "node",
      "args": ["/path/to/cobalt-grid/packages/mcp/dist/cli.js"]
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `list_docs` | Names, titles and sizes of the documents. |
| `get_doc` | A document, or the sections whose heading contains `section`. A long document without `section` returns its headings. |
| `search_docs` | The best matching sections for some words. |
| `find_api` | Looks up a prop, method, type or `localeText` key in `docs/API.md` and returns the table rows that define it. |

Each document is also a resource at `cobalt-grid-docs:///<name>`.

The server reads files and answers questions. It does not write files, run code or open the network.
