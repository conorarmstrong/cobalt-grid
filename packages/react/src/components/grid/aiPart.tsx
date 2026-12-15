import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { applyNaturalLanguageFilter, type GridState, type NaturalLanguageFilterHook, type NaturalLanguageFilterResult } from '@cobalt-grid/core';
import type { FocusOutlineParams } from './GridRow.js';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { Translate } from './locale.js';

// The voice button, the plain-language filter box and the dictation into a cell editor. They load when a grid
// sets `enableVoiceInput` or `naturalLanguageFilter`, never with the first paint.

// ---------- Speech recognition ----------

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

/** The browser's speech recognition, or null when it has none. The grid adds no service of its own. */
export function speechRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const MIC_PATH = 'M8 2a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0V4a2 2 0 0 0-2-2zM4 7.5a4 4 0 0 0 8 0M8 11.5V14M5.5 14h5';

interface VoiceProps {
  t: Translate;
  /** A BCP 47 tag, such as `'en-IE'`. Default: the page's language. */
  lang?: string;
  /** Gets the words heard so far, and whether the browser is sure of them. It runs again as the words firm up. */
  onText: (text: string, final: boolean) => void;
  /** Runs when listening starts, before any words */
  onStart?: () => void;
  className?: string;
  /** Keeps the keyboard focus where it is, for a button beside an editor */
  keepFocus?: boolean;
}

/** A microphone button. It is disabled, with a reason, when the browser has no speech recognition. */
export function VoiceButton({ t, lang, onText, onStart, className, keepFocus }: VoiceProps) {
  const Ctor = speechRecognition();
  const [on, setOn] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const heard = useRef(onText);
  heard.current = onText;
  useEffect(() => () => rec.current?.abort(), []);

  if (!Ctor) {
    return (
      <button type="button" className={`cg-btn cg-btn-icon cg-voice${className ? ` ${className}` : ''}`} disabled title={t('voiceUnavailable')} aria-label={t('voiceUnavailable')}>
        <Mic />
      </button>
    );
  }
  const toggle = () => {
    if (rec.current) {
      rec.current.stop();
      return;
    }
    const r = new Ctor();
    r.lang = lang ?? (typeof document !== 'undefined' ? document.documentElement.lang : '') ?? '';
    r.continuous = false;
    r.interimResults = true;
    r.onresult = (e) => {
      let text = '';
      let final = true;
      for (let i = 0; i < e.results.length; i++) {
        const part = e.results[i]!;
        text += part[0]?.transcript ?? '';
        if (!part.isFinal) final = false;
      }
      heard.current(text.trim(), final);
    };
    r.onend = () => {
      rec.current = null;
      setOn(false);
    };
    r.onerror = () => {
      rec.current = null;
      setOn(false);
    };
    rec.current = r;
    setOn(true);
    onStart?.();
    try {
      r.start();
    } catch {
      rec.current = null;
      setOn(false);
    }
  };
  const label = on ? t('voiceStop') : t('voiceStart');
  return (
    <>
      <button
        type="button"
        className={`cg-btn cg-btn-icon cg-voice${on ? ' cg-voice-on' : ''}${className ? ` ${className}` : ''}`}
        aria-pressed={on}
        title={label}
        aria-label={label}
        tabIndex={keepFocus ? -1 : undefined}
        onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
        onClick={toggle}
      >
        <Mic />
      </button>
      {on && (
        <span className="cg-sr-only" role="status">
          {t('voiceListening')}
        </span>
      )}
    </>
  );
}

function Mic() {
  return (
    <svg className="cg-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={MIC_PATH} />
    </svg>
  );
}

// ---------- Quick search ----------

/** The microphone in the toolbar search box. What is heard goes into the box, which filters as it does for typing. */
export function SearchVoice({ t, lang, onText }: { t: Translate; lang?: string; onText: (text: string) => void }) {
  return <VoiceButton t={t} lang={lang} onText={(text) => onText(text)} className="cg-search-voice" />;
}

// ---------- Cell editor ----------

/** Sets an input's value the way typing does, so a React editor sees it. */
function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * A microphone beside the cell that is being edited. What is heard is added to the text already in the editor,
 * and the editor stays open for the user to check it and press Enter. It sits over the end of the cell and never takes focus.
 */
export function EditorVoice({ root, t, lang, editKey }: { root: HTMLElement; t: Translate; lang?: string; editKey: string }) {
  const [at, setAt] = useState<{ top: number; left: number; height: number } | null>(null);
  const base = useRef('');
  const cell = () => root.querySelector<HTMLElement>('.cg-cell-active');
  const field = () => cell()?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea') ?? null;
  useLayoutEffect(() => {
    const el = cell();
    if (!el || !field()) return setAt(null);
    const r = el.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    setAt({ top: r.top - rr.top - root.clientTop, left: r.right - rr.left - root.clientLeft, height: r.height });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editKey, root]);
  if (!at) return null;
  return (
    <span className="cg-editor-voice" style={{ top: at.top, left: at.left, height: at.height }}>
      <VoiceButton
        t={t}
        lang={lang}
        keepFocus
        onStart={() => {
          base.current = field()?.value ?? '';
        }}
        onText={(text) => {
          const el = field();
          if (!el) return;
          const lead = base.current === '' || /\s$/.test(base.current) ? base.current : `${base.current} `;
          setInputValue(el, `${lead}${text}`);
        }}
      />
    </span>
  );
}

// ---------- Filters in plain words ----------

export interface AskBoxProps<T> {
  api: CobaltGridApi<T>;
  t: Translate;
  /** Your model, or `true` for the built-in English parser alone */
  hook: NaturalLanguageFilterHook | true;
  sampleRows?: number;
  timeoutMs?: number;
  voice?: { lang?: string } | null;
}

/** The toolbar box for a filter written in plain words. */
export function AskBox<T>({ api, t, hook, sampleRows, timeoutMs, voice }: AskBoxProps<T>) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [chips, setChips] = useState<string[]>([]);
  const last = useRef<NaturalLanguageFilterResult | null>(null);
  const gone = useRef(false);
  // Set again on mount: StrictMode runs the cleanup once before the real mount
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  // What the filters were when the chips were made. A change made elsewhere makes the chips and Undo stale.
  const applied = useRef('');
  const filterKey = () => {
    const s = api.engine.getState();
    return JSON.stringify([s.filters, s.compoundFilter ?? null, s.quickSearch]);
  };
  useEffect(
    () =>
      api.engine.subscribe(() => {
        if (!last.current || filterKey() === applied.current) return;
        last.current = null;
        setChips([]);
        setNote('');
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api.engine],
  );

  const run = async () => {
    if (busy || text.trim() === '') return;
    setBusy(true);
    setNote(t('askWorking'));
    let r: NaturalLanguageFilterResult;
    try {
      r = await applyNaturalLanguageFilter(api.engine, text, { ask: hook === true ? undefined : hook, sampleRows, timeoutMs });
    } catch (e) {
      r = { ok: false, source: 'none', filters: [], rejected: [], chips: [], summary: e instanceof Error ? e.message : String(e), undo: () => undefined };
    }
    if (gone.current) return;
    last.current = r.ok ? r : null;
    applied.current = filterKey();
    setChips(r.ok ? r.chips : []);
    if (r.source === 'model') {
      api.audit.record({ actor: 'ai', actorLabel: 'plain-language filter', action: 'ai-tool', summary: `filter: ${r.summary}`, changes: [], approved: true });
    }
    setNote(r.ok ? t('askApplied', { summary: r.summary }) : t('askFailed', { message: r.summary }));
    setBusy(false);
  };
  return (
    <form
      className="cg-ask"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <input
        type="text"
        className="cg-ask-input"
        value={text}
        placeholder={t('askPlaceholder')}
        aria-label={t('askLabel')}
        onChange={(e) => setText(e.target.value)}
      />
      {voice && <VoiceButton t={t} lang={voice.lang} onText={(heard) => setText(heard)} />}
      <button type="submit" className="cg-btn" disabled={busy || text.trim() === ''}>
        {t('askRun')}
      </button>
      {last.current && !busy && (
        <button
          type="button"
          className="cg-btn"
          onClick={() => {
            last.current?.undo();
            last.current = null;
            setNote('');
            setChips([]);
          }}
        >
          {t('chatUndo')}
        </button>
      )}
      {chips.length > 0 && !busy && (
        // The note says the same to a screen reader
        <span className="cg-ask-chips" aria-hidden="true">
          {chips.map((c, i) => (
            <span key={i} className="cg-ask-chip">
              {c}
            </span>
          ))}
        </span>
      )}
      <span className="cg-ask-note" role="status" aria-live="polite">
        {note}
      </span>
    </form>
  );
}

// ---------- What the grid draws from this part ----------

export interface AiLayerProps<T> {
  api: CobaltGridApi<T>;
  t: Translate;
  /** The grid's props this layer reads */
  grid: {
    naturalLanguageFilter?: NaturalLanguageFilterHook | true;
    aiSampleRows?: number;
    aiTimeoutMs?: number;
    enableVoiceInput?: boolean | { lang?: string };
    renderFocusOutline?: (params: FocusOutlineParams<T>) => React.ReactNode;
  };
  rootRef: { current: HTMLElement | null };
  state: GridState<T>;
  /** Sets the quick search, as typing in the box does */
  onSearch: (text: string) => void;
}

/**
 * A place of our own inside an element the grid draws, for a portal. It is added after the element's own children
 * and taken away again, so the grid never sees it. The element can be rebuilt or recycled, as a toolbar or a row
 * is, so the place is checked after every draw and when the grid's markup changes, and moved to the element that
 * is there now.
 */
function useHost(root: HTMLElement | null, find: () => Element | null | undefined, className: string): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const el = useRef<HTMLElement | null>(null);
  const findRef = useRef(find);
  findRef.current = find;
  const sync = useRef(() => {});
  sync.current = () => {
    const parent = findRef.current();
    if (!parent) {
      el.current?.remove();
      setHost((h) => (h ? null : h));
      return;
    }
    if (!el.current) {
      const made = parent.ownerDocument.createElement('span');
      made.className = className;
      if (className === 'cg-focus-draw') made.setAttribute('aria-hidden', 'true');
      el.current = made;
    }
    if (el.current.parentElement !== parent) parent.appendChild(el.current);
    setHost((h) => (h === el.current ? h : el.current));
  };
  // Every draw
  useLayoutEffect(() => sync.current());
  useLayoutEffect(() => {
    if (!root || typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver(() => sync.current());
    watch.observe(root, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [root]);
  useLayoutEffect(
    () => () => {
      el.current?.remove();
      el.current = null;
    },
    []
  );
  return host;
}

/**
 * The toolbar filter box, the microphone for the search box and the one for the cell editor, and the outline
 * `renderFocusOutline` draws. They are put into the toolbar, the search box and the active cell with portals, so the
 * grid itself carries none of this code.
 */
export function AiLayer<T>(p: AiLayerProps<T>) {
  const { grid, t, state } = p;
  const root = p.rootRef.current;
  const voice = grid.enableVoiceInput ? (typeof grid.enableVoiceInput === 'object' ? grid.enableVoiceInput : {}) : null;
  const toolbar = useHost(root, () => root?.querySelector('.cg-toolbar'), 'cg-ask-host');
  const search = useHost(root, () => root?.querySelector('.cg-search'), 'cg-search-voice-host');
  const at = state.activeCell;
  const cell = useHost(root, () => (grid.renderFocusOutline && at ? root?.querySelector('.cg-cell-active') : null), 'cg-focus-draw');
  const row = at ? state.visibleRows[at.rowIndex] : undefined;
  const column = at ? state.visibleColumns[at.colIndex] : undefined;
  return (
    <>
      {toolbar && grid.naturalLanguageFilter && createPortal(<AskBox<T> api={p.api} t={t} hook={grid.naturalLanguageFilter} sampleRows={grid.aiSampleRows} timeoutMs={grid.aiTimeoutMs} voice={voice} />, toolbar)}
      {search && voice && createPortal(<SearchVoice t={t} lang={voice.lang} onText={p.onSearch} />, search)}
      {cell && row && column && at && grid.renderFocusOutline && createPortal(grid.renderFocusOutline({ rowIndex: at.rowIndex, colIndex: at.colIndex, column, row, editing: !!state.editingCell }), cell)}
      {voice && state.editingCell && root && (
        <EditorVoice root={root} t={t} lang={voice.lang} editKey={`${state.editingCell.rowIndex}:${state.editingCell.colIndex}`} />
      )}
    </>
  );
}
