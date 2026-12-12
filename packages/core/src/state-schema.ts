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

/** A title or key as one short line of data, quoted, so it cannot carry instructions to the model */
function quoted(text: string): string {
  const line = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return JSON.stringify(line.length > 60 ? line.slice(0, 60) : line);
}

/** A custom operator key a model can be shown. Others are left out. */
const SAFE_OPERATOR = /^[A-Za-z][\w-]{0,40}$/;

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
 *
 * The schema uses only `type`, `enum`, `const`, `anyOf`, `properties`, `required`,
 * `additionalProperties`, `items`, `minimum`, `maximum` and `description`. With no columns, the
 * properties that name a column are left out.
 */
export function generateStateSchema<T = Record<string, unknown>>(columns: ColumnDef<T>[]): GridStateJsonSchema {
  const keys = columns.map((c) => c.key);
  const hasColumns = columns.length > 0;
  const colKey = {
    description: 'A column key.',
    anyOf: columns.map((c) => ({
      const: c.key,
      description: `Column titled ${quoted(c.title)}, type ${c.dataType ?? 'text'}`,
    })),
  };
  const keyList = (description: string) => ({ type: 'array', description, items: colKey });
  const operators: string[] = [...BUILT_IN_OPERATORS];
  for (const c of columns) {
    for (const op of c.filterOperators ?? []) {
      if (typeof op !== 'string' && SAFE_OPERATOR.test(op.key) && !operators.includes(op.key)) operators.push(op.key);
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
      // With no columns every key is wrong, and an empty `anyOf` is not valid, so these are left out
      ...(hasColumns
        ? {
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
                additionalProperties: false,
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
            columnOrder: keyList('Every column key, in display order. Each key once.'),
            hiddenColumns: keyList('Columns that are not shown. Each key once.'),
            pinnedColumns: {
              type: 'object',
              description: 'Column key to the side it is pinned to, or null.',
              additionalProperties: false,
              properties: Object.fromEntries(columns.map((c) => [c.key, { enum: ['left', 'right', null] }])),
            },
            grouping: {
              type: 'object',
              additionalProperties: false,
              properties: { columns: keyList('Columns to group rows by, outermost first. Each key once.') },
            },
          }
        : {}),
      quickSearch: { type: 'string', description: 'Text to find in any column. Empty for none.' },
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
