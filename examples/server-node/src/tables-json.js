// Loads protocol-tables.json: operators, aggregates, limits and error codes shared by every server.
// The master copy is tools/protocol-conformance/protocol-tables.json. This folder keeps its own copy so it still works alone.

import { readFileSync } from 'node:fs';

export const tables = JSON.parse(readFileSync(new URL('./protocol-tables.json', import.meta.url), 'utf8'));
