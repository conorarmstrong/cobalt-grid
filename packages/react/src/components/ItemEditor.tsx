'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { addLocaleText, type Translate } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';

// This form shows strings the grid itself does not, so it brings them
addLocaleText(LAZY_LOCALE_TEXT);

/** One input in the editor. Values are the text the input holds. */
export interface EditorField {
  key: string;
  label: string;
  type: 'text' | 'date' | 'datetime-local' | 'number' | 'select';
  value: string;
  /** Choices, for `select`, or suggestions, for `text` */
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
  /** For `number`. Default 0, the least a percentage takes. `null` sets no least. */
  min?: number | null;
  /** For `number`. Default 100. `null` sets no most. */
  max?: number | null;
  /** The value is shown and cannot be changed */
  readOnly?: boolean;
}

export interface ItemEditorProps {
  heading: string;
  fields: EditorField[];
  /** Keys of two date fields, where the second must not come before the first */
  range?: [string, string];
  t: Translate;
  /**
   * Without it the fields cannot be changed, only read. Return a message, or a promise of one, to keep the
   * box open and show it. While a promise is pending the box shows that it is checking.
   */
  onSave?: (values: Record<string, string>) => void | string | Promise<string | void>;
  onDelete?: () => void;
  onClose: () => void;
  /** Controls a view adds under the fields, such as the buttons that set a card's place in its lane */
  children?: React.ReactNode;
}

const inputStyle: React.CSSProperties = {
  height: 32,
  padding: '0 8px',
  font: 'inherit',
  fontSize: 13,
  color: 'inherit',
  background: 'var(--cg-bg, #0c0f17)',
  border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))',
  borderRadius: 6,
  minWidth: 0,
  width: '100%',
  boxSizing: 'border-box',
};

// `cg-btn` takes its border from a theme, and a view may be used outside one
const buttonStyle: React.CSSProperties = { border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))' };

/** The box the Kanban, Gantt and calendar views use to add, change and delete an item. */
export function ItemEditor({ heading, fields, range, t, onSave, onDelete, onClose, children }: ItemEditorProps) {
  const id = useId();
  const boxRef = useRef<HTMLFormElement | null>(null);
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Focus goes in, and back to where it was afterwards
  useEffect(() => {
    const before = document.activeElement;
    boxRef.current?.querySelector<HTMLElement>('input:enabled, select:enabled, button')?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSave || busy) return;
    const missing = fields.find((f) => f.required && !values[f.key].trim());
    if (missing) {
      setError(t('itemRequired', { field: missing.label }));
      return;
    }
    if (range && values[range[0]] && values[range[1]] && values[range[1]] < values[range[0]]) {
      setError(t('itemEndBeforeStart'));
      return;
    }
    const out = onSave(values);
    if (typeof out === 'string') setError(out);
    else if (out) {
      setBusy(true);
      void out.then(
        (message) => {
          if (!alive.current) return;
          setBusy(false);
          if (typeof message === 'string') setError(message);
        },
        (err: unknown) => {
          if (!alive.current) return;
          setBusy(false);
          setError(err instanceof Error ? err.message : t('editCheckFailed'));
        }
      );
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = boxRef.current?.querySelectorAll<HTMLElement>('input:enabled, select:enabled, button');
    if (!stops || stops.length === 0) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="cg-item-editor"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(2, 6, 23, 0.5)',
      }}
    >
      <form
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-h`}
        noValidate
        onSubmit={save}
        onKeyDown={onKeyDown}
        style={{
          width: 'min(360px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: 16,
          borderRadius: 10,
          color: 'var(--cg-text, #f8fafc)',
          background: 'var(--cg-surface-elevated, #192133)',
          border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.4)',
        }}
      >
        <strong id={`${id}-h`} style={{ fontSize: 15 }}>
          {heading}
        </strong>
        {fields.map((f) => {
          const common = {
            name: f.key,
            value: values[f.key],
            style: inputStyle,
            disabled: !onSave || f.readOnly,
            readOnly: busy,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
              const text = e.target.value;
              setValues((prev) => ({ ...prev, [f.key]: text }));
              setError('');
            },
          };
          return (
            <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              {f.label}
              {f.type === 'select' ? (
                <select {...common}>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    {...common}
                    type={f.type}
                    {...(f.type === 'number'
                      ? {
                          min: f.min === null ? undefined : (f.min ?? 0),
                          max: f.max === null ? undefined : (f.max ?? 100),
                          step: f.min === null || f.max === null ? 'any' : undefined,
                        }
                      : null)}
                    aria-required={f.required || undefined}
                    list={f.options ? `${id}-${f.key}` : undefined}
                  />
                  {f.options && (
                    <datalist id={`${id}-${f.key}`}>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value} />
                      ))}
                    </datalist>
                  )}
                </>
              )}
            </label>
          );
        })}
        {children}
        {error && (
          <div role="alert" style={{ fontSize: 12, color: 'var(--cg-danger, #fb7185)' }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          {onSave && (
            <button type="submit" className="cg-btn cg-btn-primary" style={buttonStyle} aria-disabled={busy || undefined}>
              {t(busy ? 'editChecking' : 'itemSave')}
            </button>
          )}
          <button type="button" className="cg-btn" style={buttonStyle} onClick={onClose}>
            {t('itemCancel')}
          </button>
          {onDelete && (
            <button
              type="button"
              className="cg-btn"
              style={{ ...buttonStyle, marginInlineStart: 'auto', color: 'var(--cg-danger, #fb7185)' }}
              onClick={() => (confirming ? onDelete() : setConfirming(true))}
            >
              {t(confirming ? 'itemDeleteConfirm' : 'itemDelete')}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
