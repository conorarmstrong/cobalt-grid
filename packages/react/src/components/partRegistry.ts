import { createLazyPart, type LazyPart } from '@cobalt-grid/core/internal';

// The lazy parts that a grid asks for by its props, each loaded by its own import. They have no `GridPart` name, so the public API does not
// change, and `preload()` with no names loads every one of them.
//
// To add a part, in this order:
// 1. Write the part's module. It exports what the grid needs once it has loaded. Where the first frame already draws something for the
//    feature, `CobaltGridView` keeps that shell and reads the part with `thePart.get()`, as `useSheetTools` does with `sheetPart`.
// 2. Add `export const thePart = createLazyPart('the', () => import('./grid/thePart.js'))` here, and `the: thePart` to `PARTS`.
// 3. Add `the: [...]` to `PART_PROPS` in `partTriggers.ts`: the props that switch it on. `usePartSlots` requests it while one is set
//    and draws the grid again when it arrives. A part that other code in the grid loads, such as on a key, needs no props.
// 4. Run `part-slots.test.tsx`. It checks that this file and `partTriggers.ts` agree, that each prop loads its part, and that the part's
//    files are not in the first load. Then run `node scripts/size.mjs`, whose leak table must show 0 bytes for the part.
// A hook of a part cannot be called while the part may not have loaded. Keep the state in a ref the grid owns and call a function of the
// part while drawing, as `sheetPart.readSheet` does, or draw a child component of the part.

/** Notes, merged cells and conditional formats */
export const sheetPart = createLazyPart('sheet', () => import('./grid/sheetPart.js'));

/** The column events. The state that `onXChange` controls and the filter and group events stay in the first load: the first must put the grid back at once, and the second would bring a shared core file in with it. */
export const columnEventsPart = createLazyPart('columnEvents', () => import('./grid/columnEventsPart.js'));

/** The cell flash and the panel of a detail grid */
export const rowExtrasPart = createLazyPart('rowExtras', () => import('./grid/rowExtrasPart.js'));

export const PARTS = {
  sheet: sheetPart,
  columnEvents: columnEventsPart,
  rowExtras: rowExtrasPart,
} satisfies Record<string, LazyPart<unknown>>;

export type PartName = keyof typeof PARTS;
