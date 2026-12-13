# Using Cobalt Grid with coding assistants

This page says how to give a coding assistant the Cobalt Grid docs, so it uses the real prop, method and type names. There are three parts: an MCP server, a skill file and an `llms.txt` index.

Related pages: [Getting started](GETTING_STARTED.md), [API reference](API.md), [Examples](EXAMPLES.md).

## MCP server

[`@cobalt-grid/mcp`](../packages/mcp/README.md) is a Model Context Protocol server over stdio. It carries a copy of these docs and serves them through five tools: `list_docs`, `get_doc`, `search_docs`, `find_api` and `get_example`. `find_api` looks a name up in the API reference. `get_example` returns starter or demo code with its source path.

For Claude Code:

```sh
claude mcp add cobalt-grid -- npx -y @cobalt-grid/mcp
```

For Cursor and other clients, add the command `npx -y @cobalt-grid/mcp` to the `mcpServers` setting. The [package README](../packages/mcp/README.md) has the JSON.

The packages are not on npm yet. Until the first release, run the server from a clone, as the package README describes.

## Skill file

[`skills/cobalt-grid/SKILL.md`](../skills/cobalt-grid/SKILL.md) holds the rules an assistant follows when it writes Cobalt Grid code. The MCP server serves it as well.

## llms.txt

[`llms.txt`](../llms.txt) at the repository root lists every document with a one-line description, in the [llms.txt format](https://llmstxt.org). The website serves the same index at `/llms.txt`, with links to its own pages. Run `npm run llms` after you change a document title. CI runs `npm run check:llms` and fails when the file is out of date.
