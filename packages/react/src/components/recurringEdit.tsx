'use client';

import React, { useEffect, useRef } from 'react';
import type { LocaleKey } from './grid/locale.js';
import type { Translate } from './grid/locale.js';
import type { OccurrenceScope } from '@cobalt-grid/core/internal/lazy';

// What a change to part of a series writes has no framework in it, so it is in core, where the element's calendar uses it too.
export { planOccurrenceChange, planOccurrenceDelete } from '@cobalt-grid/core/internal/lazy';
export type { OccurrenceScope, SeriesFields, SeriesAction, OccurrenceRef } from '@cobalt-grid/core/internal/lazy';

/** The small box that asks which occurrences a change reaches. */
export function ScopeDialog({ t, kind, canOne, canFollow, onPick, onClose }: { t: Translate; kind: 'edit' | 'delete'; canOne: boolean; canFollow: boolean; onPick: (scope: OccurrenceScope) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const choices: Array<[OccurrenceScope, string]> = [...(canOne ? ([['one', 'calScopeOne']] as Array<[OccurrenceScope, string]>) : []), ...(canFollow ? ([['following', 'calScopeFollowing']] as Array<[OccurrenceScope, string]>) : []), ['all', 'calScopeAll']];
  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(2, 6, 23, 0.5)' }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={t(kind === 'edit' ? 'calScopeEdit' : 'calScopeDelete')}
        data-scope-dialog
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
        style={{
          width: 'min(320px, 100%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: 16,
          borderRadius: 10,
          color: 'var(--cg-text, #f8fafc)',
          background: 'var(--cg-surface-elevated, #192133)',
          border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.4)',
        }}
      >
        <strong style={{ fontSize: 15 }}>{t(kind === 'edit' ? 'calScopeEdit' : 'calScopeDelete')}</strong>
        {choices.map(([scope, key]) => (
          <button key={scope} type="button" data-scope={scope} className="cg-btn" style={{ border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))' }} onClick={() => onPick(scope)}>
            {t(key as LocaleKey)}
          </button>
        ))}
        <button type="button" className="cg-btn" style={{ border: '1px solid var(--cg-border-strong, rgba(148,163,184,0.4))' }} onClick={onClose}>
          {t('itemCancel')}
        </button>
      </div>
    </div>
  );
}
