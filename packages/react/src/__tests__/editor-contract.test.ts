import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** The field names and types of an interface, read from its source, with comments left out */
function fields(source: string, name: string): Map<string, string> {
  const start = source.indexOf(`export interface ${name}`);
  const body = source.slice(source.indexOf('{', start) + 1);
  const end = body.search(/\n}\n/);
  const out = new Map<string, string>();
  for (const m of body.slice(0, end).matchAll(/^ {2}(\w+)\??: (.+);$/gm)) out.set(m[1], m[2]);
  return out;
}

describe('the editor contract against the React props', () => {
  it('an editor slot gets what cellEditor gets, field for field', () => {
    const theirs = fields(read('../components/grid/GridRow.tsx'), 'CellEditorParams');
    const ours = fields(read('../../../dom/src/contracts/editor.ts'), 'EditorSlotParams');
    // The formula assist is React's own. The row type is the grid's in each.
    theirs.delete('assist');
    expect([...ours.keys()].sort()).toEqual([...theirs.keys()].sort());
    for (const key of ['value', 'initialText', 'commit', 'cancel', 'error', 'errorTick', 'autoFocus', 'rowMode', 'draft', 'onDraft', 'cancelOnBlur', 'commitRange', 'context']) {
      expect(ours.get(key), key).toBe(theirs.get(key));
    }
  });

  it('the grid props and the core rules name the same settings', () => {
    const rules = read('../../../core/src/controller/edit-rules.ts');
    const grid = read('../components/grid/editOptions.ts');
    // The React types are the core's, so the two cannot drift
    expect(grid).toMatch(/EditTrigger = EditPointerTrigger/);
    expect(grid).toMatch(/EditEnterMoves = CoreEnterMoves/);
    expect(rules).toMatch(/EditPointerTrigger = 'doubleClick' \| 'click' \| 'secondClick' \| 'keyboard'/);
    expect(rules).toMatch(/EditEnterMoves = 'down' \| 'right' \| 'stay'/);
    expect(rules).toMatch(/EditMove = 'down' \| 'up' \| 'right' \| 'left' \| null/);
    expect(read('../components/grid/GridRow.tsx')).toMatch(/export type EditMove = 'down' \| 'up' \| 'right' \| 'left' \| null/);
  });
});
