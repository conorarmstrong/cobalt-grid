import type { Doc, DocStore } from './docs.js';
import type { ExampleStore } from './examples.js';

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string };
}

/** The protocol versions this server can speak. The first is the newest. */
export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

export const SERVER_INFO = { name: 'cobalt-grid-docs', version: '2.4.0' };

const URI_PREFIX = 'cobalt-grid-docs:///';

/** A whole document is not sent when it is longer than this. The reader gets its headings instead. */
const WHOLE_DOC_LIMIT = 20000;

const TOOLS = [
  {
    name: 'list_docs',
    description: 'Lists the Cobalt Grid documents with their titles and sizes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_doc',
    description:
      'Returns a document, or one section of it. A long document without a section returns its list of headings. Names come from list_docs, for example API.md.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Document name, such as API.md or guides/angular.md.' },
        section: { type: 'string', description: 'Part of a heading. Returns every section whose heading contains it.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_docs',
    description: 'Finds the sections of the docs that best match some words. Returns the heading and the start of each section.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 25, description: 'Default 8.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_api',
    description:
      'Looks up an exported name, prop, method, type or localeText key in the API reference. Use it before writing a name you are not sure of. Returns the table rows that define it.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'For example setSortModel, enableRowSelection or calPrev.' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_example',
    description:
      'Returns starter or demo code for a feature, with its source path in the repository. Give a feature name or keywords, for example "server-side rows", "spreadsheet formulas" or "tanstack query". Returns the best three matches.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A feature name or keywords.' },
        limit: { type: 'integer', minimum: 1, maximum: 5, description: 'Default 3.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
];

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function str(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.trim() === '') throw new RpcError(-32602, `"${name}" must be a non-empty string`);
  return v;
}

function snippet(s: string, max = 280): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

function callTool(store: DocStore, examples: ExampleStore | undefined, name: string, args: Record<string, unknown>): ToolResult {
  switch (name) {
    case 'list_docs':
      return text(store.docs.map((d) => `${d.name}: ${d.title} (${d.text.length} characters)`).join('\n'));
    case 'get_doc': {
      const doc = store.get(str(args.name, 'name'));
      if (!doc) return text(`No document called "${String(args.name)}". Call list_docs for the names.`, true);
      const wanted = typeof args.section === 'string' ? args.section.trim().toLowerCase() : '';
      if (wanted) {
        const hits = doc.sections.filter((s) => s.heading.toLowerCase().includes(wanted));
        if (hits.length === 0) return text(`No heading in ${doc.name} contains "${args.section}". Headings:\n${headings(doc)}`, true);
        return text(hits.map((s) => s.text.trimEnd()).join('\n\n'));
      }
      if (doc.text.length > WHOLE_DOC_LIMIT) {
        return text(`${doc.name} is ${doc.text.length} characters. Ask for a section with the "section" argument. Headings:\n${headings(doc)}`);
      }
      return text(doc.text);
    }
    case 'search_docs': {
      const limit = typeof args.limit === 'number' ? Math.min(25, Math.max(1, Math.floor(args.limit))) : 8;
      const hits = store.search(str(args.query, 'query'), limit);
      if (hits.length === 0) return text('No section matches.');
      return text(
        hits.map(({ section }) => `${section.doc} > ${section.path || section.doc}\n${snippet(section.text.replace(/^#.*\n/, ''))}`).join('\n\n'),
      );
    }
    case 'find_api': {
      const hits = store.findApi(str(args.name, 'name'));
      if (hits.length === 0) return text(`"${String(args.name)}" is not in the API reference. Try search_docs.`);
      return text(hits.map((h) => `${h.name}  [${h.doc} > ${h.section}]\n${h.line}`).join('\n\n'));
    }
    case 'get_example': {
      const query = str(args.query, 'query');
      if (!examples || examples.examples.length === 0) return text('No examples are available in this install.', true);
      const limit = typeof args.limit === 'number' ? Math.min(5, Math.max(1, Math.floor(args.limit))) : 3;
      const hits = examples.search(query, limit);
      if (hits.length === 0) return text(`No example matches "${query}". Try search_docs.`);
      return text(
        hits
          .map((e) => `${e.title} (${e.kind})\nSource: ${e.path}${e.trimmed ? ' (part of the file)' : ''}\n\n\`\`\`${/\.html$/.test(e.path) ? 'html' : 'tsx'}\n${e.code}\n\`\`\``)
          .join('\n\n'),
      );
    }
    default:
      throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

function headings(doc: Doc): string {
  return doc.sections
    .filter((s) => s.heading)
    .map((s) => `${'  '.repeat(Math.max(0, s.level - 1))}${s.heading}`)
    .join('\n');
}

/** Handles one request. Returns nothing for a notification. */
export function handleMessage(store: DocStore, msg: unknown, examples?: ExampleStore): JsonRpcResponse | undefined {
  if (typeof msg !== 'object' || msg === null || Array.isArray(msg) || (msg as JsonRpcRequest).jsonrpc !== '2.0' || typeof (msg as JsonRpcRequest).method !== 'string') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  }
  const req = msg as JsonRpcRequest;
  const isNotification = req.id === undefined;
  const params = req.params && typeof req.params === 'object' ? req.params : {};
  try {
    const result = dispatch(store, req.method, params, examples);
    return isNotification ? undefined : { jsonrpc: '2.0', id: req.id as JsonRpcId, result };
  } catch (e) {
    if (isNotification) return undefined;
    const err = e instanceof RpcError ? e : new RpcError(-32603, e instanceof Error ? e.message : 'Internal error');
    return { jsonrpc: '2.0', id: req.id as JsonRpcId, error: { code: err.code, message: err.message } };
  }
}

function dispatch(store: DocStore, method: string, params: Record<string, unknown>, examples?: ExampleStore): unknown {
  switch (method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: SERVER_INFO,
        instructions: 'Use find_api before writing a Cobalt Grid prop, method or type name. Use search_docs for how-to questions. Use get_example for starter or demo code.',
      };
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return undefined;
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call': {
      const args = params.arguments && typeof params.arguments === 'object' ? (params.arguments as Record<string, unknown>) : {};
      try {
        return callTool(store, examples, str(params.name, 'name'), args);
      } catch (e) {
        // A bad argument is the caller's mistake. The protocol returns it as a result the model can read.
        if (e instanceof RpcError && e.code === -32602 && TOOLS.some((t) => t.name === params.name)) return text(e.message, true);
        throw e;
      }
    }
    case 'resources/list':
      return {
        resources: store.docs.map((d) => ({ uri: URI_PREFIX + d.name, name: d.name, title: d.title, mimeType: 'text/markdown' })),
      };
    case 'resources/read': {
      const uri = str(params.uri, 'uri');
      const doc = uri.startsWith(URI_PREFIX) ? store.get(uri.slice(URI_PREFIX.length)) : undefined;
      if (!doc) throw new RpcError(-32002, `Resource not found: ${uri}`);
      return { contents: [{ uri, mimeType: 'text/markdown', text: doc.text }] };
    }
    default:
      throw new RpcError(-32601, `Method not found: ${method}`);
  }
}
