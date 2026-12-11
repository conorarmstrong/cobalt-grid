import type { ColumnDef, FilterOperator } from './types.js';

// ==================== GRID STATE SCHEMA FOR A MODEL TO FILL IN ====================

/** A JSON Schema (draft 2020-12) object. Plain data, safe to pass to any tool-calling API. */
export interface GridStateJsonSchema {
  $schema: 'https://json-schema.org/draft/2020-12/schema';
  title: string;
  description: string;
  type: 'object';
  additionalProperties: false;
  properties: Record<string, unknown>;
}

const BUILT_IN_OPERATORS: FilterOperator[] = [
  'contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith',
  'gt', 'gte', 'lt', 'lte', 'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'regex', 'relative',
];

/**
 * Describes the part of the grid's state a model may fill in: sort, filters, quick search,
 * grouping, hidden columns, column order, pinning and paging. Column keys are limited to the
 * grid's own columns, each with its title and type as the description. Pass the model's answer
 * to `engine.restoreState`. It checks the answer again and reports what it left out, so the
 * schema guides the model and is not the only check.
 */
export function generateStateSchema<T = Record<string, unknown>>(columns: ColumnDef<T>[]): GridStateJsonSchema {
  const keys = columns.map((c) => c.key);
  // JSON Schema does not allow an empty `oneOf`, and with no columns no key is right
  const colKey =
    columns.length > 0
      ? {
          description: 'A column key.',
          oneOf: columns.map((c) => ({
            const: c.key,
            description: `${c.title} (${c.dataType ?? 'text'})`,
          })),
        }
      : { description: 'A column key. The grid has no columns.', not: {} };
  const keyList = (description: string) => ({ type: 'array', description, items: colKey, uniqueItems: true });
  const operators: string[] = [...BUILT_IN_OPERATORS];
  for (const c of columns) {
    for (const op of c.filterOperators ?? []) {
      if (typeof op !== 'string' && !operators.includes(op.key)) operators.push(op.key);
    }
  }
  const scalar = { type: ['string', 'number', 'boolean', 'null'] };

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Cobalt Grid state',
    description:
      `The view of a grid with ${keys.length} column${keys.length === 1 ? '' : 's'}. ` +
      'Leave out any property that should not change.',
    type: 'object',
    additionalProperties: false,
    properties: {
      sortModel: {
        type: 'array',
        description: 'Sort order. The first item sorts first.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['colKey', 'direction'],
          properties: {
            colKey,
            direction: { enum: ['asc', 'desc'] },
            nullsPosition: { enum: ['first', 'last'] },
          },
        },
      },
      filters: {
        type: 'array',
        description: 'One condition per item. All of them must match. `between` uses value and valueTo. `in` and `notIn` take a list.',
        items: {
          type: 'object',
          required: ['colKey', 'operator'],
          properties: {
            colKey,
            operator: { enum: operators },
            value: { anyOf: [scalar, { type: 'array', items: scalar }] },
            valueTo: scalar,
            caseSensitive: { type: 'boolean' },
          },
        },
      },
      quickSearch: { type: 'string', description: 'Text to find in any column. Empty for none.' },
      columnOrder: keyList('Every column key, in display order.'),
      hiddenColumns: keyList('Columns that are not shown.'),
      pinnedColumns: {
        type: 'object',
        description: 'Column key to the side it is pinned to, or null.',
        propertyNames: colKey,
        additionalProperties: { enum: ['left', 'right', null] },
      },
      grouping: {
        type: 'object',
        additionalProperties: false,
        properties: { columns: keyList('Columns to group rows by, outermost first.') },
      },
      pagination: {
        type: 'object',
        additionalProperties: false,
        properties: {
          enabled: { type: 'boolean' },
          pageIndex: { type: 'integer', minimum: 0 },
          pageSize: { type: 'integer', minimum: 1, maximum: 10000 },
        },
      },
    },
  };
}
