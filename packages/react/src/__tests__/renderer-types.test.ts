import { expectTypeOf, it } from 'vitest';
import type { CellRendererParams, GroupRowRendererParams, ExpandIconParams, CellEditorParams, CobaltGridProps } from '../index.js';

type Rec = { a: string };

it('exports the renderer param types that the docs name, with the shapes they give', () => {
  expectTypeOf<CellRendererParams<Rec>>().toHaveProperty('formattedValue').toEqualTypeOf<string>();
  expectTypeOf<CellRendererParams<Rec>>().toHaveProperty('rowIndex').toEqualTypeOf<number>();
  expectTypeOf<GroupRowRendererParams<Rec>>().toHaveProperty('toggle').toEqualTypeOf<() => void>();
  expectTypeOf<GroupRowRendererParams<Rec>>().toHaveProperty('count').toEqualTypeOf<number>();
  expectTypeOf<ExpandIconParams<Rec>>().toHaveProperty('row');
  expectTypeOf<CellEditorParams<Rec>>().toHaveProperty('value');
  // They are the types the props take
  expectTypeOf<NonNullable<CobaltGridProps<Rec>['renderCell']>>().parameter(0).toEqualTypeOf<CellRendererParams<Rec>>();
  expectTypeOf<NonNullable<CobaltGridProps<Rec>['renderGroupRow']>>().parameter(0).toEqualTypeOf<GroupRowRendererParams<Rec>>();
});
