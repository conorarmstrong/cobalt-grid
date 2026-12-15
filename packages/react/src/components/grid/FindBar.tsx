import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

export { createFindController } from './findController.js';

export interface FindBarProps {
  query: string;
  onQuery: (text: string) => void;
  /** Matches found so far */
  count: number;
  /** The current match, from 0, or -1 */
  index: number;
  /** False while the search is still running */
  done: boolean;
  capped: boolean;
  /** The most matches that are kept */
  cap: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  t: Translate;
  locale?: string;
  /** Bumps each time Ctrl+F is pressed, to put the cursor back in the box */
  focusTick: number;
}

/** The find bar over the grid. It loads when find is first opened. */
export function FindBar({ query, onQuery, count, index, done, capped, cap, onNext, onPrev, onClose, t, locale, focusTick }: FindBarProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusTick]);

  // The bar sits over the top of the grid. Start it below the toolbar, so it never covers a toolbar button
  const bar = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const root = bar.current?.parentElement;
    const toolbar = root?.querySelector(':scope > .cg-toolbar');
    const next = root && toolbar ? Math.round(toolbar.getBoundingClientRect().bottom - root.getBoundingClientRect().top) + 8 : undefined;
    setTop(next);
  }, [focusTick]);

  const n = (v: number) => v.toLocaleString(locale);
  let status = '';
  if (query !== '') {
    if (count === 0) status = done ? t('findNone') : t('findSearching');
    else {
      const total = capped ? t('findCapped', { n: n(cap) }) : n(count) + (done ? '' : '+');
      status = t('findCount', { current: n(Math.max(0, index) + 1), total });
    }
  }

  return (
    <div ref={bar} className="cg-find-bar" role="search" aria-label={t('findLabel')} style={top === undefined ? undefined : { insetBlockStart: top }}>
      <input
        ref={input}
        className="cg-input cg-find-input"
        type="search"
        value={query}
        spellCheck={false}
        autoComplete="off"
        placeholder={t('findPlaceholder')}
        aria-label={t('findLabel')}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) onPrev();
            else onNext();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
      />
      <span className="cg-find-count" role="status" aria-live="polite">
        {status}
        {capped && <span className="cg-sr-only"> {t('findCappedNote', { n: n(cap) })}</span>}
      </span>
      <button type="button" className="cg-btn cg-btn-ghost cg-find-btn" disabled={count === 0} aria-label={t('findPrev')} title={t('findPrev')} onClick={onPrev}>
        <span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}>
          <Icon name="chevronDown" size={12} />
        </span>
      </button>
      <button type="button" className="cg-btn cg-btn-ghost cg-find-btn" disabled={count === 0} aria-label={t('findNext')} title={t('findNext')} onClick={onNext}>
        <Icon name="chevronDown" size={12} />
      </button>
      <button type="button" className="cg-btn cg-btn-ghost cg-find-btn" aria-label={t('findClose')} title={t('findClose')} onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}
