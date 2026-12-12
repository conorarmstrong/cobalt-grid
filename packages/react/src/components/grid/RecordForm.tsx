import React from 'react';
import { coercePastedValue, getCellValue, isCellEditable, isColumnFormulaEnabled } from '@cobalt-grid/core';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { applyChangeGate, candidateRow, invalidEntryMessage, parseEntryText, type PendingCellEdit } from '../../hooks/cellEditGate.js';
import type { CheckEditsParams } from '../../hooks/editFlow.js';
import { limitColumnNumber } from './editOptions.js';
import { ItemEditor, type EditorField } from '../ItemEditor.js';
import type { RecordFormProps } from './useRecordForm.js';

const NUMERIC = new Set(['number', 'currency']);

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  return String(value);
}

function fieldFor<T>(col: ColumnDef<T>, value: unknown, readOnly: boolean, yes: string, no: string): EditorField {
  const base = { key: col.key, label: col.title, value: toText(value), readOnly };
  if (col.dataType === 'boolean') {
    return { ...base, type: 'select', value: value ? 'true' : 'false', options: [{ value: 'true', label: yes }, { value: 'false', label: no }] };
  }
  if (col.options && col.options.length > 0 && (col.dataType === 'select' || col.dataType === 'badge')) {
    const options = col.options.map((o) => ({ value: String(o.value), label: o.label }));
    if (!options.some((o) => o.value === base.value)) options.unshift({ value: base.value, label: '' });
    return { ...base, type: 'select', options };
  }
  if (col.dataType && NUMERIC.has(col.dataType)) return { ...base, type: 'number', min: null, max: null };
  if (col.dataType === 'date') return { ...base, type: 'date', value: /^\d{4}-\d{2}-\d{2}/.test(base.value) ? base.value.slice(0, 10) : '' };
  return { ...base, type: 'text' };
}

/** Edits one record, or adds one, in the box the views use. Every field goes through the same checks as a cell. */
export function RecordForm<T>({ target, hook, coerce, enableFormulas, beforeChange, unreadable, t, onClose }: RecordFormProps<T>) {
  const { engine } = hook;
  const s = engine.getState();
  const adding = target.mode === 'add';
  const row = adding ? undefined : engine.getRowById(target.rowId);
  React.useEffect(() => {
    if (!adding && !row) onClose();
  }, [adding, row, onClose]);
  // A check that finishes after the form was cancelled or closed writes nothing
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // What each field held when the form opened. A field changed elsewhere meanwhile is not the user's edit.
  const opened = React.useRef<{ key: string; texts: Record<string, string> } | null>(null);
  if (!adding && !row) return null;
  const draft: GridRow<T> = row ?? { id: '' as never, data: ((target as { defaults?: Partial<T> }).defaults ?? {}) as T, kind: 'data' };
  const serverRows = s.serverSide.enabled;
  const editable = adding ? !serverRows || engine.serverEditing().add : !serverRows || Boolean(s.serverSide.editable);
  const cols = s.visibleColumns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'sparkline' && !c.actions);
  const stored = (c: ColumnDef<T>) => (row ? (row.formulas?.[c.key] ?? getCellValue(row, c)) : getCellValue(draft, c));
  const usable = (c: ColumnDef<T>) => isCellEditable(c, draft, s.treeData, s.readOnly);
  const shown = adding ? cols.filter(usable) : cols;
  const fields = shown.map((c) => fieldFor(c, stored(c), !usable(c), t('recordYes'), t('recordNo')));

  const formKey = adding ? 'add' : String(target.rowId);
  if (!opened.current || opened.current.key !== formKey) opened.current = { key: formKey, texts: Object.fromEntries(fields.map((f) => [f.key, f.value])) };
  const initial = opened.current.texts;

  const read = (c: ColumnDef<T>, text: string): unknown => {
    const option = c.options?.find((o) => String(o.value) === text);
    if (option && (c.dataType === 'select' || c.dataType === 'badge')) return option.value;
    if (c.dataType === 'boolean') return text === 'true';
    if (text === '') return null;
    if (c.dataType === 'date') return coercePastedValue(text, c);
    return limitColumnNumber(c as ColumnDef<unknown>, parseEntryText(text, draft, c, isColumnFormulaEnabled(c, enableFormulas), (x) => coerce(c, x)));
  };

  const save = (values: Record<string, string>): string | Promise<string | void> | void => {
    const edits: PendingCellEdit<T>[] = [];
    for (const f of fields) {
      const c = shown.find((x) => x.key === f.key);
      if (!c || f.readOnly || (values[f.key] === initial[f.key] && !adding)) continue;
      if (adding && values[f.key] === '') continue;
      edits.push({ row: draft, col: c, before: adding ? undefined : stored(c), value: read(c, values[f.key]) });
    }
    if (edits.length === 0 && !adding) {
      onClose();
      return;
    }
    for (const e of edits) {
      const message = invalidEntryMessage(e.value, candidateRow(draft, edits), e.col, unreadable);
      if (message !== null) return `${e.col.title}: ${message || t('recordRefused')}`;
    }
    const params: CheckEditsParams<T> = {
      source: adding ? 'add' : 'record',
      changes: edits.map((e) => ({ row: draft, column: e.col, before: e.before, after: e.value })),
    };
    const write = (): string | void => {
      if (adding) {
        const gated = applyChangeGate<T, PendingCellEdit<T>>(edits, 'rowEdit', {
          before: beforeChange,
          readOnly: s.readOnly,
          unreadable,
          shown: (_r, _c, v) => v,
        });
        if (gated.refused.length > 0) return t('recordRefused');
        // With `onCellEditRequest` the app adds the record
        if (hook.requestAdd(gated.accepted.map((e) => ({ row: draft, column: e.col, before: undefined, after: e.value })))) {
          onClose();
          return;
        }
        try {
          const bound = gated.accepted.map((e) => ({ ...e, value: hook.bindEntry(e.value, e.col) }));
          engine.addRow(candidateRow(draft, bound).data, undefined, 'ui');
        } catch (err) {
          return err instanceof Error ? err.message : t('recordRefused');
        }
        onClose();
        return;
      }
      const result = hook.commitCellEdits(
        edits.map((e) => ({ rowId: draft.id, colKey: e.col.key, value: e.value })),
        'Record Edit'
      );
      if (!result.ok) return result.invalid[0]?.message ?? t('recordRefused');
      if (result.refused > 0) return t('recordRefused');
      onClose();
    };
    const check = hook.runCheck;
    if (!check) return write();
    return check(params, t('editCheckFailed')).then((message) => (mounted.current ? (message ?? write()) : undefined));
  };

  return (
    <ItemEditor
      key={adding ? 'add' : `edit-${String(draft.id)}`}
      heading={t(adding ? 'recordAdd' : 'recordEdit')}
      fields={fields}
      t={t}
      onClose={onClose}
      onSave={editable ? save : undefined}
    />
  );
}
