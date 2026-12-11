#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DocStore } from './docs.js';
import { handleMessage } from './server.js';

function docsDir(): string {
  const i = process.argv.indexOf('--docs');
  if (i >= 0 && process.argv[i + 1]) return path.resolve(process.argv[i + 1]);
  if (process.env.COBALT_GRID_DOCS) return path.resolve(process.env.COBALT_GRID_DOCS);
  // From a clone: packages/mcp/dist/cli.js is three levels below the repository root.
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs');
}

const dir = docsDir();
if (!existsSync(dir)) {
  process.stderr.write(`Docs folder not found: ${dir}\nPass --docs <folder> or set COBALT_GRID_DOCS.\n`);
  process.exit(1);
}
const store = new DocStore(dir);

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
      reply = handleMessage(store, JSON.parse(line));
    } catch {
      reply = { jsonrpc: '2.0' as const, id: null, error: { code: -32700, message: 'Parse error' } };
    }
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  }
});
process.stdin.on('end', () => process.exit(0));
