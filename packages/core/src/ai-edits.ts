import type { AuditGovernanceManager, GovernedProposal } from './audit-governance.js';
import { isCellEditable } from './cell-editability.js';
import { candidateRow, invalidEntryMessage, parseEntryText } from './controller/edit-gate.js';
import type { CellEditsResult } from './controller/edit-session.js';
import { getCellValue } from './data-pipeline.js';
import type { GridEngine } from './grid-engine.js';
import type { CellMutation } from './history.js';
import { cellText } from './rich-types.js';
import { coercePastedValue } from './spreadsheet-coerce.js';
import type { ColumnDef, ColumnKey, GridRow, RowId } from './types.js';

// Edits an assistant proposes. Nothing here writes to the grid until a person approves, and the cells are checked again when they do.

/** The most cells one proposal may change, so a person can read all of it before approving */
const MAX_EDITS = 100;
const MAX_TEXT = 10_000;

/** How the grid writes proposed edits once a person approves them. */
export interface ProposeEditsOptions<T = Record<string, unknown>> {
  /** Writes the cells as one undo step, through the checks a user edit gets. `api.commitCellEdits` of the React grid does. */
  commit: (edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[], label: string) => Pick<CellEditsResult, 'mutations' | 'requested'>;
  /** Whether a person may edit the cell. Default: the column's `editable` and the grid's `readOnly`. */
  canEdit?: (column: ColumnDef<T>, row: GridRow<T>) => boolean;
}

/** What a decision on a proposal did. When `ok` is false the proposal keeps its status and `message` says why. */
export interface ProposalOutcome {
  ok: boolean;
  message: string;
}

/** Edits waiting for a person. `approve`, `reject` and `rollback` never throw. */
export interface ToolProposal {
  /** The proposal's id in the audit log */
  id: string;
  changes: { rowId: RowId; colKey: ColumnKey; title: string; before: unknown; after: unknown }[];
  /** Writes the changes, unless a cell has changed or can no longer be edited since they were proposed */
  approve: () => ProposalOutcome;
  reject: () => ProposalOutcome;
  /** Puts an approved proposal's cells back, unless one was edited after the approval */
  rollback: () => ProposalOutcome;
}

const cells = (n: number) => `${n} cell${n === 1 ? '' : 's'}`;
const at = (rowId: RowId, colKey: ColumnKey) => `"${colKey}" of row ${String(rowId)}`;
const same = (a: unknown, b: unknown) => Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

/** Turns a model's value into what the column stores. `problem` says why it cannot. */
function readValue<T>(value: unknown, row: GridRow<T>, col: ColumnDef<T>): { value: unknown } | { problem: string } {
  if (value === null) return { value };
  if (typeof value !== 'string' && typeof value !== 'boolean' && !(typeof value === 'number' && Number.isFinite(value))) return { problem: 'the value must be text, a number, true, false or null' };
  const option = col.dataType === 'select' && col.options?.length ? col.options.find((o) => String(o.value) === String(value)) : undefined;
  if (option) return { value: option.value };
  if (col.dataType === 'select' && col.options?.length) return { problem: 'the value is not one of the options' };
  const text = String(value);
  if (text.length > MAX_TEXT) return { problem: 'the value is too long' };
  const read = parseEntryText(text, row, col, false, (t) => coercePastedValue(t, col));
  // A formula could read any cell of the grid, and shows as its result, so a person could not judge it from the list
  if (typeof read === 'string' && read.startsWith('=')) return { problem: 'formulas cannot be proposed' };
  return { value: read };
}

export function proposeEdits<T>(
  engine: GridEngine<T>,
  audit: AuditGovernanceManager,
  options: ProposeEditsOptions<T>,
  actorLabel: string,
  summary: string,
  edits: { rowId: unknown; colKey: unknown; value: unknown }[]
): ToolProposal | string {
  if (edits.length === 0) return 'Refused: no cells to change.';
  if (edits.length > MAX_EDITS) return `Refused: ${edits.length} cells, and at most ${MAX_EDITS} can be proposed at once.`;

  /** Why these cells cannot take these values now, or null */
  const problem = (list: { row: GridRow<T>; col: ColumnDef<T>; value: unknown }[]): string | null => {
    const s = engine.getState();
    const byRow = new Map<RowId, typeof list>();
    for (const e of list) byRow.set(e.row.id, [...(byRow.get(e.row.id) ?? []), e]);
    for (const e of list) {
      const cell = at(e.row.id, e.col.key);
      if (s.readOnly || !(options.canEdit?.(e.col, e.row) ?? isCellEditable(e.col, e.row, s.treeData))) return `${cell} cannot be edited`;
      if (e.row.formulas?.[e.col.key] !== undefined) return `${cell} holds a formula`;
      const group = (byRow.get(e.row.id) ?? []).map((x) => ({ ...x, before: undefined }));
      const message = invalidEntryMessage(e.value, candidateRow(e.row, group), e.col, () => 'the column cannot read the value');
      if (message !== null) return `${cell}: ${message}`;
    }
    return null;
  };

  const list: { row: GridRow<T>; col: ColumnDef<T>; before: unknown; value: unknown }[] = [];
  const seen = new Set<string>();
  for (const e of edits) {
    const row = typeof e.rowId === 'string' || typeof e.rowId === 'number' ? engine.getRowById(e.rowId) : undefined;
    if (!row || (row.kind && row.kind !== 'data')) return `Refused: no row with id ${String(e.rowId)}.`;
    const col = typeof e.colKey === 'string' ? engine.getColumn(e.colKey) : undefined;
    if (!col) return `Refused: unknown column "${String(e.colKey)}".`;
    const cell = at(row.id, col.key);
    if (seen.has(cell)) return `Refused: ${cell} is listed twice.`;
    seen.add(cell);
    const read = readValue(e.value, row, col);
    if ('problem' in read) return `Refused: ${cell}: ${read.problem}.`;
    const before = getCellValue(row, col);
    // An unchanged value in a masked column is listed too: leaving it out would tell the model its guess was right
    if (col.dataType === 'masked' || !same(before, read.value)) list.push({ row, col, before, value: read.value });
  }
  if (list.length === 0) return 'Refused: the cells hold these values already.';
  const bad = problem(list);
  if (bad) return `Refused: ${bad}.`;

  const { id } = audit.createAIProposal(actorLabel, summary, list.map((e) => ({ rowId: e.row.id, colKey: e.col.key, before: e.before, after: e.value })));
  // Read from the audit log each time: it follows a row whose key changes, and the app may have decided the proposal itself
  const stored = (): GovernedProposal | undefined => audit.getProposals().find((p) => p.id === id);
  let written: CellMutation[] = [];

  /** The first cell that no longer holds `want`, or is gone */
  const moved = (changes: { rowId: RowId; colKey: ColumnKey; want: unknown }[]): string | null => {
    for (const c of changes) {
      const row = engine.getRowById(c.rowId);
      const col = engine.getColumn(c.colKey);
      if (!row || !col || !same(row.formulas?.[c.colKey] ?? getCellValue(row, col), c.want)) return at(c.rowId, c.colKey);
    }
    return null;
  };
  const decide = (from: GovernedProposal['status'], run: (p: GovernedProposal) => ProposalOutcome) => (): ProposalOutcome => {
    const p = stored();
    if (!p || p.status !== from) return { ok: false, message: `Refused: the proposal is ${p?.status ?? 'gone'}.` };
    try {
      return run(p);
    } catch (e) {
      return { ok: false, message: `Refused: ${e instanceof Error ? e.message : String(e)}` };
    }
  };

  return {
    id,
    // A masked column never shows its values
    changes: list.map((e) => ({ rowId: e.row.id, colKey: e.col.key, title: e.col.title, ...(e.col.dataType === 'masked' ? { before: cellText(e.before, e.col), after: cellText(e.value, e.col) } : { before: e.before, after: e.value }) })),
    approve: decide('pending', (p) => {
      const stale = moved(p.changes.map((c) => ({ ...c, want: c.before })));
      if (stale) return { ok: false, message: `Refused: ${stale} has changed since this was proposed.` };
      const now = problem(p.changes.map((c) => ({ row: engine.getRowById(c.rowId)!, col: engine.getColumn(c.colKey)!, value: c.after })));
      if (now) return { ok: false, message: `Refused: ${now}.` };
      const done = options.commit(p.changes.map((c) => ({ rowId: c.rowId, colKey: c.colKey, value: c.after })), summary);
      if (!done.requested && done.mutations.length === 0) return { ok: false, message: 'Refused: the grid did not accept the changes.' };
      written = done.mutations;
      audit.approveProposal(id, () => undefined);
      if (done.requested) return { ok: true, message: `Approved. ${cells(p.changes.length)} sent to the app.` };
      const left = p.changes.filter((c) => !written.some((m) => m.rowId === c.rowId && m.colKey === c.colKey)).length;
      return { ok: true, message: `Changed ${cells(written.length)}.${left > 0 ? ` The grid refused ${left}.` : ''}` };
    }),
    reject: decide('pending', () => {
      audit.rejectProposal(id);
      return { ok: true, message: 'Rejected. Nothing was changed.' };
    }),
    rollback: decide('approved', () => {
      if (written.length === 0) return { ok: false, message: 'Refused: the app wrote these changes, so the grid cannot take them back.' };
      const stale = moved(written.map((m) => ({ ...m, want: m.after })));
      // Undo in the grid may have put them back already
      if (stale && moved(written.map((m) => ({ ...m, want: m.before }))) !== null) return { ok: false, message: `Refused: ${stale} was edited after the approval.` };
      if (!stale) {
        const done = options.commit(written.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.before })), `Undo: ${summary}`);
        if (done.mutations.length < written.length) return { ok: false, message: `Refused: the grid put back ${done.mutations.length} of ${cells(written.length)}.` };
      }
      audit.rollbackProposal(id, () => undefined);
      return { ok: true, message: `Put back ${cells(written.length)}.` };
    }),
  };
}
