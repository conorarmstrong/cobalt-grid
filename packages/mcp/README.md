# @cobalt-grid/mcp

A Model Context Protocol server over stdio. It gives coding assistants the Cobalt Grid docs, the API names and starter code, so they stop guessing prop names. It has no dependencies and needs Node 22 or later.

The package carries its own copy of the docs, so it works offline and matches the version you installed. It does not write files, run code or open the network.

## Install

The packages are not on npm yet. Until the first release, use [a clone](#run-it-from-a-clone). After it, nothing needs installing, because `npx` fetches the server:

```sh
npx @cobalt-grid/mcp
```

## Add it to an assistant

Claude Code:

```sh
claude mcp add cobalt-grid -- npx -y @cobalt-grid/mcp
```

Cursor, in `.cursor/mcp.json`, and any other client that reads an `mcpServers` object:

```json
{
  "mcpServers": {
    "cobalt-grid": {
      "command": "npx",
      "args": ["-y", "@cobalt-grid/mcp"]
    }
  }
}
```

A client that runs a command over stdio needs only the command `npx -y @cobalt-grid/mcp`.

## Tools

| Tool | What it does |
| --- | --- |
| `list_docs` | Names, titles and sizes of the documents. |
| `get_doc` | A document, or the sections whose heading contains `section`. A long document without `section` returns its headings. |
| `search_docs` | The best matching sections for some words. |
| `find_api` | Looks up a prop, method, type or `localeText` key in `docs/API.md` and returns the table rows that define it. |
| `get_example` | Starter or demo code for a feature name or keywords, with its source path in the repository. Returns the best three matches. |

Each document is also a resource at `cobalt-grid-docs:///<name>`.

`get_example` searches the starters in `examples/starters` and the demos in `apps/demos/src/demos`. For a demo it returns the part between the `// snippet:start` and `// snippet:end` markers. Without markers it returns the whole file, trimmed to about 6000 characters.

## Where the docs come from

In order:

1. `--docs <folder>`.
2. The `COBALT_GRID_DOCS` environment variable.
3. The copy inside the package, at `dist/docs`. The build copies `docs/` and `skills/cobalt-grid/SKILL.md` there, and the example sources into `dist/examples`.
4. The `docs` folder of a clone, when the package is run from `packages/mcp/dist` in a checkout that has no bundled copy.

## Run it from a clone

```sh
npm install
npm run build --workspace=@cobalt-grid/mcp
node packages/mcp/dist/cli.js
```

Point an assistant at `node /path/to/cobalt-grid/packages/mcp/dist/cli.js` in place of the `npx` command above.
