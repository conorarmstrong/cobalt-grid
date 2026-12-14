import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CellMutation, GridRow } from '@cobalt-grid/core';
import { propertyDraft, propertyLines, propertyOption as optionOf, propertyText as shown, readPropertyDraft, writePath, type PropertyOption, type PropertySchema, type PropertySpec, type PropertyType } from '@cobalt-grid/core/internal/lazy';
import type { CobaltGrid as CobaltGridComponent, CobaltGridProps } from './CobaltGrid.js';
import type { CellEditorParams, CellRendererParams, CobaltGridColumn } from './grid/GridRow.js';
import { sameStrings, useValueStateLazy } from '../hooks/useValueStateLazy.js';
import { addLocaleText, createTranslator, useLocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';

// The heads of the two columns are words the grid itself does not show, so this part brings them
addLocaleText(LAZY_LOCALE_TEXT);

export type { PropertyOption, PropertySchema, PropertySpec, PropertyType };

/** What `onChange` says changed. */
export interface PropertyChange {
  key: string;
  value: unknown;
  previous: unknown;
}

export interface PropertyGridProps
  extends Pick<CobaltGridProps<Record<string, unknown>>, 'theme' | 'height' | 'minHeight' | 'maxHeight' | 'className' | 'style' | 'dir' | 'locale' | 'localeText'> {
  /** The object shown. It is not changed: edits go to `onChange` as a new object. Keep it in state and give it back. */
  object: Record<string, unknown>;
  /** The properties to show. Without it every key of `object` is shown, typed by its value. */
  schema?: PropertySchema;
  /** A property was edited. `next` is a copy of `object` with the change made. */
  onChange?: (next: Record<string, unknown>, change: PropertyChange) => void;
  /** Nothing can be edited */
  readOnly?: boolean;
  /** The heads of the two columns. Default `Property` and `Value`, in the language of `localeText`. */
  nameTitle?: string;
  valueTitle?: string;
  /** Leave out the row of column heads */
  hideHeader?: boolean;
  /** Categories that are closed. Set on mount and again when the list changes. The user can open and close them between. */
  collapsedCategories?: string[];
  /** The width of the name column. Default 220. */
  nameWidth?: number;
}

type Row = Record<string, unknown>;

/** The editor of one property, chosen by its type. Enter and a click away save, Escape leaves. */
function PropertyEditor({ value, row, commit, cancel }: CellEditorParams<Row>): React.ReactElement {
  const spec = row.data.__spec as PropertySpec;
  const type = row.data.__type as PropertyType;
  const [draft, setDraft] = useState<string>(propertyDraft(type, value));
  const [problem, setProblem] = useState<string | null>(null);
  const done = useRef(false);

  // A flag toggles at once: opening it is the click
  useEffect(() => {
    if (type !== 'boolean' || done.current) return;
    done.current = true;
    commit(!value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (type === 'boolean') return <span className="cg-props-name" aria-hidden="true" />;

  const typed = (): { ok: boolean; value?: unknown } => {
    const r = readPropertyDraft(draft, type, spec, value);
    if (!r.ok) {
      setProblem(r.message);
      return { ok: false };
    }
    return { ok: true, value: r.value };
  };
  const save = (move?: 'down' | null) => {
    const r = typed();
    if (r.ok) commit(r.value, move ?? null);
  };
  const common = {
    className: 'cg-props-edit',
    autoFocus: true,
    'aria-invalid': problem !== null ? true : undefined,
    title: problem || undefined,
    onBlur: () => save(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (e.key === 'Enter' && !(type === 'longText' && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        save('down');
      }
    },
  };
  if (type === 'select') {
    return (
      <select {...common} value={draft} onChange={(e) => setDraft(e.target.value)}>
        {spec.options?.map(optionOf).map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  if (type === 'longText') return <textarea {...common} value={draft} onChange={(e) => setDraft(e.target.value)} />;
  const inputType = type === 'number' ? 'number' : type === 'date' ? 'date' : type === 'color' ? 'color' : 'text';
  return (
    <input
      {...common}
      type={inputType}
      value={type === 'color' && !/^#[0-9a-f]{6}$/i.test(draft) ? '#000000' : draft}
      min={type === 'number' ? spec.min : undefined}
      max={type === 'number' ? spec.max : undefined}
      step={type === 'number' ? spec.step : undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        setProblem(null);
      }}
    />
  );
}

function PropertyValue({ value, row }: CellRendererParams<Row>): React.ReactElement {
  const spec = row.data.__spec as PropertySpec;
  const type = row.data.__type as PropertyType;
  if (type === 'boolean' && !spec.format) {
    return (
      <span role="checkbox" aria-checked={Boolean(value)} aria-readonly="true" aria-label={String(row.data.name ?? row.data.key ?? '')}>
        {value ? '☑' : '☐'}
      </span>
    );
  }
  const text = shown(spec, type, value);
  if (type === 'color' && text) {
    return (
      <span>
        <span className="cg-props-swatch" style={{ background: text }} />
        {text}
      </span>
    );
  }
  return <span>{text}</span>;
}

/**
 * The code of `PropertyGrid`. It loads the first time a property grid shows, with the grid it is built on.
 */
/** The grid is given, not imported, so this part is not tied to the first load by it. */
export function PropertyGridView({ grid: CobaltGrid, object, schema, onChange, readOnly, nameTitle, valueTitle, hideHeader, collapsedCategories, nameWidth = 220, ...gridProps }: PropertyGridProps & { grid: typeof CobaltGridComponent }): React.ReactElement {
  const pack = useLocaleText(gridProps.localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const nameHead = nameTitle ?? t('propertyName');
  const valueHead = valueTitle ?? t('propertyValue');
  const [shut, setShut] = useValueStateLazy<string[]>(collapsedCategories, [], false, sameStrings);
  const closed = useMemo(() => new Set(shut), [shut]);
  const objectRef = useRef(object);
  objectRef.current = object;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const rows = useMemo<GridRow<Row>[]>(
    () =>
      propertyLines(object, schema, closed, Boolean(readOnly)).map((l): GridRow<Row> =>
        l.category
          ? { id: l.id, kind: 'data', data: { key: l.key, name: l.name, __category: l.key, __open: l.open } }
          : { id: l.id, kind: 'data', data: { key: l.key, name: l.name, value: l.value, __spec: l.spec, __type: l.type, __readOnly: l.readOnly } }
      ),
    [schema, object, readOnly, closed]
  );

  const columns = useMemo<CobaltGridColumn<Row>[]>(
    () => [
      {
        key: 'name',
        title: nameHead,
        width: nameWidth,
        sortable: false,
        resizable: true,
        cellClass: 'cg-props-name',
        cellRenderer: ({ value, row }) => <span title={(row.data.__spec as PropertySpec | undefined)?.description}>{String(value ?? '')}</span>,
      },
      {
        key: 'value',
        title: valueHead,
        width: 260,
        flex: 1,
        sortable: false,
        editable: (row) => !row.data.__readOnly && !row.data.__category,
        cellRenderer: (p) => <PropertyValue {...p} />,
        cellEditor: (p) => <PropertyEditor {...p} />,
        valueFormatter: (value, row) => (row.data.__spec ? shown(row.data.__spec as PropertySpec, row.data.__type as PropertyType, value) : ''),
      },
    ],
    [nameHead, valueHead, nameWidth]
  );

  const changed = (changes: CellMutation[]) => {
    for (const c of changes) {
      if (c.colKey !== 'value' || typeof c.rowId !== 'string' || !c.rowId.startsWith('prop:')) continue;
      const key = c.rowId.slice(5);
      const next = writePath(objectRef.current, key, c.after);
      objectRef.current = next;
      onChangeRef.current?.(next, { key, value: c.after, previous: c.before });
    }
  };

  const toggle = (cat: string) => setShut(closed.has(cat) ? shut.filter((c) => c !== cat) : [...shut, cat]);

  return (
    <CobaltGrid<Row>
      {...gridProps}
      rows={rows}
      columns={columns}
      rowHeight={32}
      hideHeader={hideHeader}
      showToolbar={false}
      showStatusBar={false}
      enableContextMenu={false}
      enableColumnMenu={false}
      editTrigger="click"
      onCellValueChanged={changed}
      isFullWidthRow={(row) => row.data.__category !== undefined}
      renderFullWidthRow={({ row }) => (
        <button type="button" className="cg-props-category" aria-expanded={Boolean(row.data.__open)} onClick={() => toggle(String(row.data.__category))}>
          <span aria-hidden="true">{row.data.__open ? '▾' : '▸'}</span>
          {String(row.data.name)}
        </button>
      )}
    />
  );
}
