#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DocStore } from './docs.js';
import { ExampleStore } from './examples.js';
import { resolvePaths } from './paths.js';
import { handleMessage } from './server.js';

const paths = resolvePaths(process.argv, process.env, path.dirname(fileURLToPath(import.meta.url)));
if (!existsSync(paths.docsDir)) {
  process.stderr.write(`Docs folder not found: ${paths.docsDir}\nPass --docs <folder> or set COBALT_GRID_DOCS.\n`);
  process.exit(1);
}
const store = new DocStore(paths.docsDir);
const examples = new ExampleStore(paths.examplesRoot);

// One JSON message per line, in both directions. Logs go to stderr only.
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buffer += chunk;
  let nl: number;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let reply;
    try {
      reply = handleMessage(store, JSON.parse(line), examples);
    } catch {
      reply = { jsonrpc: '2.0' as const, id: null, error: { code: -32700, message: 'Parse error' } };
    }
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  }
});
process.stdin.on('end', () => process.exit(0));
