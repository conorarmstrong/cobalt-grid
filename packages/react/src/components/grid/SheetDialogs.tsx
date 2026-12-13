import React, { useEffect, useId, useRef, useState } from 'react';
import type { ConditionalFormat, ConditionalFormatStyle, FilterOperator } from '@cobalt-grid/core';
import { Popover } from './Menus.js';

// The logic of notes, merges and rules loads with the dialogs, so the grid asks for one part
export * from './sheetLogic.js';
export { AnchoredOverlays } from './anchoredOverlays.js';
import type { LocaleKey } from './locale.js';
import type { SheetDialogsProps } from './sheetDialogHost.js';

// The lazy part for notes and conditional formats: the note editor and the rule list.

type NoteDialog = Extract<SheetDialogsProps['dialog'], { kind: 'note' }>;

function NoteEditor({ dialog, setNote, close, t }: Pick<SheetDialogsProps, 'setNote' | 'close' | 't'> & { dialog: NoteDialog }) {
  const [text, setText] = useState(dialog.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // The popover is hidden until it has a place, and a hidden box cannot take focus
    const id = requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, []);
  const save = () => {
    setNote(dialog.rowId, dialog.colKey, text);
    close();
  };
  return (
    <div className="cg-sheet-dialog">
      <textarea
        ref={ref}
        className="cg-input cg-note-text"
        rows={5}
        value={text}
        aria-label={t('noteLabel')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          }
        }}
      />
      <div className="cg-sheet-actions">
        <button type="button" className="cg-btn" onClick={save}>
          {t('noteSave')}
        </button>
        {dialog.text !== '' && (
          <button
            type="button"
            className="cg-btn"
            onClick={() => {
              setNote(dialog.rowId, dialog.colKey, null);
              close();
            }}
          >
            {t('noteDelete')}
          </button>
        )}
        <button type="button" className="cg-btn" onClick={close}>
          {t('noteCancel')}
        </button>
      </div>
    </div>
  );
}

const OPERATORS: Array<[FilterOperator, LocaleKey]> = [
  ['gt', 'opGt'],
  ['gte', 'opGte'],
  ['lt', 'opLt'],
  ['lte', 'opLte'],
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['between', 'opBetween'],
  ['contains', 'opContains'],
  ['notContains', 'opNotContains'],
  ['startsWith', 'opStartsWith'],
  ['endsWith', 'opEndsWith'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];

/** Each pair of colours keeps the text above 4.5 to 1 on its fill */
const STYLES: Array<[string, LocaleKey, ConditionalFormatStyle]> = [
  ['red', 'cfRed', { backgroundColor: '#ffc7ce', color: '#9c0006' }],
  ['yellow', 'cfYellow', { backgroundColor: '#ffeb9c', color: '#7a4a00' }],
  ['green', 'cfGreen', { backgroundColor: '#c6efce', color: '#006100' }],
  ['bold', 'cfBold', { bold: true }],
  ['strike', 'cfStrike', { strikethrough: true }],
];

const VALUELESS = new Set(['isEmpty', 'isNotEmpty']);

function Rules({ initial, columns, formats, setFormats, close, t }: Pick<SheetDialogsProps, 'columns' | 'formats' | 'setFormats' | 'close' | 't'> & { initial: string | null }) {
  const id = useId();
  const [column, setColumn] = useState<string>(initial ?? '');
  const [operator, setOperator] = useState<FilterOperator>('gt');
  const [value, setValue] = useState('');
  const [valueTo, setValueTo] = useState('');
  const [style, setStyle] = useState('red');
  const title = (key: string) => columns.find((c) => c.key === key)?.title ?? key;
  const label = (r: ConditionalFormat) =>
    `${r.columns ? r.columns.map(title).join(', ') : t('cfAllColumns')}: ${t(OPERATORS.find(([o]) => o === r.operator)?.[1] ?? 'filterCondition')}${
      VALUELESS.has(r.operator) ? '' : ` ${String(r.value ?? '')}${r.operator === 'between' ? ` ${t('and')} ${String(r.valueTo ?? '')}` : ''}`
    }`;
  const numeric = (key: string) => {
    const col = columns.find((c) => c.key === key);
    return col?.dataType === 'number' || col?.dataType === 'currency' || col?.dataType === 'percent';
  };
  const read = (text: string): unknown => (column !== '' && numeric(column) && text.trim() !== '' && !Number.isNaN(Number(text)) ? Number(text) : text);
  const add = () => {
    const picked = STYLES.find(([k]) => k === style)?.[2] ?? {};
    const rule: ConditionalFormat = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      operator,
      style: picked,
      ...(column !== '' ? { columns: [column] } : null),
      ...(VALUELESS.has(operator) ? null : { value: read(value) }),
      ...(operator === 'between' ? { valueTo: read(valueTo) } : null),
    };
    setFormats([...formats, rule]);
  };
  return (
    <div className="cg-sheet-dialog" role="group" aria-label={t('cfOpen')}>
      <ul className="cg-sheet-rules">
        {formats.length === 0 && <li className="cg-sheet-empty">{t('cfNone')}</li>}
        {formats.map((r) => (
          <li key={r.id}>
            <span className="cg-sheet-swatch" style={{ background: r.style.backgroundColor, color: r.style.color, fontWeight: r.style.bold ? 700 : undefined, textDecoration: r.style.strikethrough ? 'line-through' : undefined }} aria-hidden="true">
              Aa
            </span>
            <span className="cg-sheet-rule-text">{label(r)}</span>
            <button type="button" className="cg-btn" onClick={() => setFormats(formats.filter((f) => f.id !== r.id))} aria-label={`${t('cfRemove')}: ${label(r)}`}>
              {t('cfRemove')}
            </button>
          </li>
        ))}
      </ul>
      <div className="cg-sheet-form">
        <label htmlFor={`${id}-c`}>{t('cfColumn')}</label>
        <select id={`${id}-c`} className="cg-input" value={column} onChange={(e) => setColumn(e.target.value)}>
          <option value="">{t('cfAllColumns')}</option>
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-o`}>{t('filterCondition')}</label>
        <select id={`${id}-o`} className="cg-input" value={operator} onChange={(e) => setOperator(e.target.value as FilterOperator)}>
          {OPERATORS.map(([o, k]) => (
            <option key={o} value={o}>
              {t(k)}
            </option>
          ))}
        </select>
        {!VALUELESS.has(operator) && (
          <>
            <label htmlFor={`${id}-v`}>{t('cfValue')}</label>
            <input id={`${id}-v`} className="cg-input" value={value} onChange={(e) => setValue(e.target.value)} />
          </>
        )}
        {operator === 'between' && (
          <>
            <label htmlFor={`${id}-t`}>{t('cfValueTo')}</label>
            <input id={`${id}-t`} className="cg-input" value={valueTo} onChange={(e) => setValueTo(e.target.value)} />
          </>
        )}
        <label htmlFor={`${id}-s`}>{t('cfStyle')}</label>
        <select id={`${id}-s`} className="cg-input" value={style} onChange={(e) => setStyle(e.target.value)}>
          {STYLES.map(([k, l]) => (
            <option key={k} value={k}>
              {t(l)}
            </option>
          ))}
        </select>
      </div>
      <div className="cg-sheet-actions">
        <button type="button" className="cg-btn" onClick={add}>
          {t('cfAdd')}
        </button>
        <button type="button" className="cg-btn" onClick={close}>
          {t('cfClose')}
        </button>
      </div>
    </div>
  );
}

export function SheetDialogs(props: SheetDialogsProps) {
  const { dialog, close, t, dir, themeClass, themeStyle, returnFocus } = props;
  return (
    <Popover
      dir={dir}
      x={dialog.x}
      y={dialog.y}
      onClose={close}
      themeClass={themeClass}
      themeStyle={themeStyle}
      className="cg-sheet-popover"
      label={dialog.kind === 'note' ? t('noteLabel') : t('cfOpen')}
      returnFocus={returnFocus}
    >
      {dialog.kind === 'note' ? <NoteEditor dialog={dialog} setNote={props.setNote} close={close} t={t} /> : <Rules initial={dialog.colKey} columns={props.columns} formats={props.formats} setFormats={props.setFormats} close={close} t={t} />}
    </Popover>
  );
}
