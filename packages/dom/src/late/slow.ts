import { late } from '../late.js';
import { buildCellModel, buildUtilityCells } from '../model/cell-model.js';
import { buildRowModel } from '../model/row-model.js';
import { createCellRec, patchCell } from '../patch/cell-patch.js';
import { patchRowRec, releaseSlots, syncSlotRow } from '../patch/row-patch.js';

/** The model path of a row: the builders of the models and the writers of them. The quick path of plain text cells does not need it. */
export const slow = { buildCellModel, buildUtilityCells, buildRowModel, createCellRec, patchCell, patchRowRec, releaseSlots, syncSlotRow };
export type SlowPath = typeof slow;

late.slow = slow;
