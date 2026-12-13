import React, { useEffect, useSyncExternalStore } from 'react';
import { formulaAssistPart } from '../lazyParts.js';
import type { CellAddress } from '@cobalt-grid/core';
import type { FormulaPreview } from '../../hooks/useCobaltGrid.js';
import type { Translate } from './locale.js';

// The part of formula editing that is there from the first draw: a holder for the text being
// typed, and the places the lazy `FormulaAssist` part plugs into. The rest loads when a cell
// editor first holds a formula.

/** Takes a click on a cell while a formula is edited. True when it put the cell into the formula. */
export interface FormulaPointHost {
  start(rowIndex: number, colIndex: number): boolean;
}

export interface FormulaDraft {
  get(): string;
  set(text: string): void;
  subscribe(listener: () => void): () => void;
}

export function createFormulaDraft(): FormulaDraft {
  let text = '';
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    set(next) {
      if (next === text) return;
      text = next;
      for (const fn of [...listeners]) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

/** What a cell editor needs to help with a formula. One per grid. */
export interface FormulaAssistContext {
  point: { current: FormulaPointHost | null };
  draft: FormulaDraft;
  /** Function names the formula engine knows, or the built-in ones until it has loaded */
  functions: () => string[];
  /** Named ranges */
  names: () => string[];
  /** Reads and works out typed formula text for the cell being edited, storing nothing. Null when it cannot say yet. */
  preview: (text: string) => FormulaPreview | null;
  t: Translate;
}

const none = () => '';
const idle = () => 'idle' as const;

/** Draws the outlines of the cells a formula names. Nothing is drawn, or loaded, for plain text. */
export function FormulaRefsHost({ draft }: { draft: FormulaDraft }) {
  const text = useSyncExternalStore(draft.subscribe, draft.get, none);
  useSyncExternalStore(formulaAssistPart.subscribe, formulaAssistPart.status, idle);
  const part = formulaAssistPart.get();
  if (!part || !text.startsWith('=')) return null;
  return <part.FormulaRefsLayer text={text} />;
}

export interface FormulaAssistProps {
  assist: FormulaAssistContext;
  input: React.RefObject<HTMLInputElement | null>;
  text: string;
  /** Replace the text of the editor and select `start` to `end` after it draws */
  apply: (text: string, start: number, end: number) => void;
  /** The editor hands its key presses here first. True means the key was used. */
  keys: React.MutableRefObject<((e: React.KeyboardEvent) => boolean) | null>;
}

/** Suggestions, the argument hint and the click-to-insert hook for one open formula editor */
export function LazyFormulaAssist(props: FormulaAssistProps) {
  useSyncExternalStore(formulaAssistPart.subscribe, formulaAssistPart.status, idle);
  useEffect(() => {
    formulaAssistPart.request();
  }, []);
  const part = formulaAssistPart.get();
  return part ? <part.FormulaAssist {...props} /> : null;
}

export interface FormulaPreviewProps {
  text: string;
  run: (text: string) => FormulaPreview | null;
  t: Translate;
}

/**
 * The result of the formula being typed in the formula bar, or why it cannot be read. It shows only
 * while something in the bar has focus. The cell editor shows the same in its help.
 */
export function LazyFormulaPreview({ at, run, ...rest }: Omit<FormulaPreviewProps, 'run'> & { at: CellAddress | null; run: (text: string, at: CellAddress | null) => FormulaPreview | null }) {
  useSyncExternalStore(formulaAssistPart.subscribe, formulaAssistPart.status, idle);
  useEffect(() => {
    formulaAssistPart.request();
  }, []);
  const part = formulaAssistPart.get();
  return part ? <part.FormulaBarPreview {...rest} at={at} run={run} /> : null;
}
