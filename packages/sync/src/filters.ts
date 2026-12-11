import type { CompoundFilter, ServerBlockRequest } from '@cobalt-grid/core';
import { TransportError } from './errors.js';
import type { WireFilter } from './protocol.js';

/** The operators of protocol version 1. A server refuses any other. */
const WIRE_OPERATORS: ReadonlySet<string> = new Set([
  'contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte',
  'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'regex',
]);

type Leaf = ServerBlockRequest['filters'][number];

function fail(why: string): never {
  throw new TransportError('bad_request', `The server protocol cannot take this filter: ${why}`);
}

function leaf(f: Leaf): WireFilter {
  if (!WIRE_OPERATORS.has(String(f.operator))) fail(`the operator "${String(f.operator)}" is not one the protocol knows`);
  if (f.extraConditions && f.extraConditions.length > 0) fail('a column filter with several conditions must come in the compound filter');
  const { extraConditions: _c, extraLogic: _l, ...rest } = f;
  return { ...rest } as WireFilter;
}

function flatten(c: CompoundFilter, out: WireFilter[]): void {
  if (c.conditions.length === 0) return;
  if (c.logic === 'OR' && c.conditions.length > 1) fail('protocol version 1 joins filters by AND only, so an OR cannot be sent');
  for (const cond of c.conditions) {
    if ('logic' in cond) flatten(cond, out);
    else {
      if (!cond.extraConditions || cond.extraConditions.length === 0) out.push(leaf(cond));
      else {
        if (cond.extraLogic === 'OR') fail('protocol version 1 joins filters by AND only, so an OR cannot be sent');
        const { extraConditions, extraLogic: _l, ...first } = cond;
        out.push(leaf(first));
        for (const extra of extraConditions) out.push(leaf({ ...extra, colKey: cond.colKey }));
      }
    }
  }
}

/**
 * The filters to put on the wire for a block request. Protocol version 1 holds a list of filters
 * joined by AND, so an AND-only compound filter is flattened into it and the same column may
 * appear more than once. A filter the protocol cannot express, an OR of several conditions or an
 * operator of the grid's own, throws a `bad_request` error. The grid then shows its error state.
 * Nothing is sent that the server would apply differently.
 */
export function wireFilters(request: Pick<ServerBlockRequest, 'filters' | 'compoundFilter'>): WireFilter[] {
  const out = request.filters.map(leaf);
  if (request.compoundFilter) flatten(request.compoundFilter, out);
  return out;
}
