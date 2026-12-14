import type { CompoundFilter, ServerBlockRequest } from '@cobalt-grid/core';
import { relativeDateRange } from '@cobalt-grid/core/internal/lazy';
import { TransportError } from './errors.js';
import type { WireFilter } from './protocol.js';

type Leaf = ServerBlockRequest['filters'][number];

function fail(why: string): never {
  throw new TransportError('bad_request', `The server protocol cannot take this filter: ${why}`);
}

/** The first day of the week for a column: its `filterParams.weekStartsOn`, or Monday when it has none. */
export type WeekStart = (colKey: string) => number | undefined;

function leaf(f: Leaf, weekStart?: WeekStart): WireFilter {
  if (f.extraConditions && f.extraConditions.length > 0) fail('a column filter with several conditions must come in the compound filter');
  const { extraConditions: _c, extraLogic: _l, ...rest } = f;
  // A named range such as last week goes out as the dates it covers today, which the protocol knows
  if (rest.operator === 'relative') {
    const range = relativeDateRange(rest.value, new Date(), weekStart?.(String(rest.colKey)));
    if (!range) fail(`no date range is called ${String(rest.value)}`);
    return { colKey: rest.colKey, operator: 'between', value: range[0], valueTo: range[1] } as WireFilter;
  }
  return { ...rest } as WireFilter;
}

function flatten(c: CompoundFilter, out: WireFilter[], weekStart?: WeekStart): void {
  if (c.conditions.length === 0) return;
  if (c.logic === 'OR' && c.conditions.length > 1) fail('protocol version 1 joins filters by AND only, so an OR cannot be sent');
  for (const cond of c.conditions) {
    if ('logic' in cond) flatten(cond, out, weekStart);
    else {
      if (!cond.extraConditions || cond.extraConditions.length === 0) out.push(leaf(cond, weekStart));
      else {
        if (cond.extraLogic === 'OR') fail('protocol version 1 joins filters by AND only, so an OR cannot be sent');
        const { extraConditions, extraLogic: _l, ...first } = cond;
        out.push(leaf(first, weekStart));
        for (const extra of extraConditions) out.push(leaf({ ...extra, colKey: cond.colKey }, weekStart));
      }
    }
  }
}

/**
 * The filters to put on the wire for a block request. Protocol version 1 holds a list of filters
 * joined by AND, so an AND-only compound filter is flattened into it and the same column may
 * appear more than once. A filter the protocol cannot express, an OR of several conditions, throws a
 * `bad_request` error and the grid shows its error state. An operator the server does not know, such
 * as a column's own, is sent by key as it is, and the server answers `bad_request`.
 * A `relative` filter is turned into the dates it covers today, counting weeks from `weekStart` of its column.
 */
export function wireFilters(request: Pick<ServerBlockRequest, 'filters' | 'compoundFilter'>, weekStart?: WeekStart): WireFilter[] {
  const out = request.filters.map((f) => leaf(f, weekStart));
  if (request.compoundFilter) flatten(request.compoundFilter, out, weekStart);
  return out;
}
