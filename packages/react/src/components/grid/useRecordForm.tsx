import React, { useCallback, useEffect, useState } from 'react';
import type { ColumnDef, RowId } from '@cobalt-grid/core';
import { createLazyPart } from '@cobalt-grid/core/internal';
import type { BeforeCellChangeParams, BeforeCellChangeResult } from '../../hooks/cellEditGate.js';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import type { Translate } from './locale.js';
import { withLocaleText } from './localeParts.js';

/** The form for one record. It loads the first time a record is edited or added. */
export const recordFormPart = createLazyPart('record-form', withLocaleText(() => import('./RecordForm.js')));

export type RecordTarget<T> = { mode: 'edit'; rowId: RowId } | { mode: 'add'; defaults?: Partial<T> };

export interface RecordFormProps<T> {
  target: RecordTarget<T>;
  hook: UseCobaltGridResult<T>;
  /** Reads typed text as the column's value, as the cell editor does */
  coerce: (col: ColumnDef<T>, value: unknown) => unknown;
  enableFormulas: boolean;
  beforeChange?: (params: BeforeCellChangeParams<T>) => BeforeCellChangeResult;
  unreadable: (col: ColumnDef<T>) => string;
  t: Translate;
  onClose: () => void;
}

export interface RecordFormArgs<T> extends Omit<RecordFormProps<T>, 'target' | 'onClose'> {
  showNotice: (text: string) => void;
}

/**
 * Opens the form for a record, and gives the element to draw. The form is the `ItemEditor` the
 * Kanban, Gantt and calendar views use.
 */
export function useRecordForm<T>(args: RecordFormArgs<T>): {
  open: (target: RecordTarget<T>) => void;
  element: React.ReactNode;
} {
  const [target, setTarget] = useState<RecordTarget<T> | null>(null);
  const { showNotice, t } = args;
  const Form = recordFormPart.get()?.RecordForm;
  const open = useCallback(
    (next: RecordTarget<T>) => {
      recordFormPart.load().then(
        () => setTarget(next),
        () => showNotice(t('loadFailed'))
      );
    },
    [showNotice, t]
  );
  const close = useCallback(() => setTarget(null), []);
  // Nothing is held for a grid that goes away while the form loads
  useEffect(() => () => setTarget(null), []);
  const element = target && Form ? <Form {...args} target={target} onClose={close} /> : null;
  return { open, element };
}
