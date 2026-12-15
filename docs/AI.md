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

The server is on npm, so `npx` needs no clone. To run it from a clone instead, see the package README.

## Skill file

[`skills/cobalt-grid/SKILL.md`](../skills/cobalt-grid/SKILL.md) holds the rules an assistant follows when it writes Cobalt Grid code. The MCP server serves it as well.

## llms.txt

[`llms.txt`](../llms.txt) at the repository root lists every document with a one-line description, in the [llms.txt format](https://llmstxt.org). The website serves the same index at `/llms.txt`, with links to its own pages. Run `npm run llms` after you change a document title. CI runs `npm run check:llms` and fails when the file is out of date.

## Filters in plain language

The grid can turn a phrase such as "EMEA deals over 100k that closed last month" into column filters. The grid ships no model and no API key, and makes no network call. You pass a function, `naturalLanguageFilter`, that talks to your own model:

```tsx
<CobaltGrid
  rows={rows}
  columns={columns}
  showToolbar
  naturalLanguageFilter={async (text, schema, { signal }) => {
    const res = await fetch('/api/filter', { method: 'POST', body: JSON.stringify({ text, schema }), signal });
    return res.json(); // a list of ColumnFilter
  }}
/>
```

- The function is given the phrase and the column schema: keys, titles, types and options. It is given no cell values unless you set `aiSampleRows` above 0.
- The reply is checked against the columns and the filter operators. An unknown column or operator, a value a column cannot read, an unsafe regex, a list or a value that is too long, a relative date that is not a known name or anything that is not a plain filter object is refused. Nothing in a reply is run. A reply with no filters at all counts as refused, so it never clears the user's filters. A good reply replaces the column filters and the compound filter.
- If the function throws, takes longer than `aiTimeoutMs` (20 seconds unless you set it, and 0 or a value that is not a finite number waits for ever) or gives a reply that is refused, the built-in English reader answers instead. It needs no model, so it also works offline. `naturalLanguageFilter={true}` uses the reader alone.
- The filters that were applied show as chips, and an Undo button puts the grid back.

The reader understands dates, number ranges, negation, `and` and `or` across columns, values the columns hold and synonyms of column titles. The list is in [Voice, plain-language filters and chat](API.md#voice-plain-language-filters-and-chat). The element, and the Vue, Angular, Svelte, Solid, Preact and Lit packages, take the same property.
