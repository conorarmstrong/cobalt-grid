import { columnReader, withColumnRules } from '@cobalt-grid/core/internal/column-rules';
import { compileExpression, type ColumnDef } from '@cobalt-grid/core';
import type { ElementPart } from './host.js';

// The column settings `cellClassRules` and `editableWhen`, which are expressions. This part gives each such column the `cellClass` and
// `editable` functions they stand for, over the columns the engine holds, and does it again for columns that are set later. A column it has
// done is marked, so it is not done twice. Until this has loaded the classes are not added and the cells are not editable.

type Data = Record<string, unknown>;
const DONE = Symbol('cobalt.columnRules');

const needs = (c: ColumnDef<Data>): boolean => (c.cellClassRules !== undefined || c.editableWhen !== undefined) && !(c as unknown as Record<symbol, unknown>)[DONE];

const part: ElementPart<Data> = {
  install(cx) {
    let seen: unknown;
    const wrap = () => {
      const { columns } = cx.engine.getState();
      if (columns === seen) return;
      if (!columns.some(needs)) {
        seen = columns;
        return;
      }
      const read = columnReader(columns);
      const next = columns.map((c) => (needs(c) ? Object.assign(withColumnRules(c, columns, read, compileExpression), { [DONE]: true }) : c));
      cx.engine.setColumns(next);
      seen = cx.engine.getState().columns;
    };
    wrap();
    return { update: wrap, render: wrap };
  },
};

export default part;
