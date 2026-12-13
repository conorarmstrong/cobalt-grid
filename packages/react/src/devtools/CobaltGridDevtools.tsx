'use client';

import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import type { GridEngine } from '@cobalt-grid/core';
import { startRecorder, type DevtoolsRecorder } from './recorder.js';

declare const process: { env: { NODE_ENV?: string } };

// The panel is a separate file that loads the first time it is opened
const Panel = lazy(() => import('./DevtoolsPanel.js'));

export interface CobaltGridDevtoolsProps<T> {
  /** The result of `useCobaltGrid`, or anything with the grid's `engine` */
  api: { engine: GridEngine<T> };
  /** Open at first. Default false. */
  defaultOpen?: boolean;
  /** Show in a production build too. Default false: the panel then renders nothing. */
  force?: boolean;
}

function production(): boolean {
  try {
    return process.env.NODE_ENV === 'production';
  } catch {
    return false;
  }
}

/**
 * A panel for development that shows the engine's state, how long and how often it recomputed, and a
 * log of changes. Import it from `@cobalt-grid/react/devtools`, which the main entry does not load.
 * Use one for each grid.
 */
export function CobaltGridDevtools<T = Record<string, unknown>>({ api, defaultOpen = false, force = false }: CobaltGridDevtoolsProps<T>): ReactNode {
  const { engine } = api;
  const off = production() && !force;
  const [open, setOpen] = useState(defaultOpen);
  const [recorder, setRecorder] = useState<DevtoolsRecorder | null>(null);

  useEffect(() => {
    if (off) return;
    const r = startRecorder(engine);
    setRecorder(r);
    return () => {
      r.stop();
      setRecorder(null);
    };
  }, [engine, off]);

  if (off || !recorder) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 8, bottom: 8, zIndex: 2147483000, font: '12px ui-monospace, Menlo, monospace' }}
      >
        Grid devtools
      </button>
    );
  }
  return (
    <Suspense fallback={null}>
      <Panel engine={engine as unknown as GridEngine<never>} recorder={recorder} onClose={() => setOpen(false)} />
    </Suspense>
  );
}
