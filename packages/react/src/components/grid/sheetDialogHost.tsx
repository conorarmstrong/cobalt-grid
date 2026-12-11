import React, { useEffect, useSyncExternalStore } from 'react';
import type { ColumnDef, ConditionalFormat, ColumnKey, RowId } from '@cobalt-grid/core';
import { sheetDialogsPart } from '../lazyParts.js';
import type { Translate } from './locale.js';

// The part of notes and conditional formats that is there from the first draw: the props of the
// dialogs. Their code loads when one first opens.

export interface SheetDialogsProps {
  dialog: { kind: 'note'; rowId: RowId; colKey: ColumnKey; text: string; x: number; y: number } | { kind: 'formats'; colKey: ColumnKey | null; x: number; y: number };
  columns: ColumnDef<unknown>[];
  formats: ConditionalFormat[];
  setFormats: (next: ConditionalFormat[]) => void;
  setNote: (rowId: RowId, colKey: ColumnKey, text: string | null) => void;
  close: () => void;
  t: Translate;
  dir: 'ltr' | 'rtl';
  themeClass: string;
  themeStyle?: React.CSSProperties;
  returnFocus: () => void;
}

const idle = () => 'idle' as const;

export function SheetDialogHost(props: SheetDialogsProps) {
  useSyncExternalStore(sheetDialogsPart.subscribe, sheetDialogsPart.status, idle);
  useEffect(() => {
    sheetDialogsPart.request();
  }, []);
  const part = sheetDialogsPart.get();
  return part ? <part.SheetDialogs {...props} /> : null;
}
