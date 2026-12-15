'use client';

import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { GridEngine } from '@cobalt-grid/core';
import { devtoolsStateRows, devtoolsTimingRows } from '@cobalt-grid/core/internal/lazy';
import type { DevtoolsRecorder } from './recorder.js';

type Tab = 'state' | 'timings' | 'events';

const box: CSSProperties = {
  position: 'fixed',
  right: 8,
  bottom: 8,
  width: 360,
  maxHeight: '60vh',
  display: 'flex',
  flexDirection: 'column',
  background: '#101820',
  color: '#e6edf3',
  font: '12px/1.4 ui-monospace, Menlo, monospace',
  border: '1px solid #3b4a5a',
  borderRadius: 6,
  zIndex: 2147483000,
};
const cell: CSSProperties = { padding: '2px 8px', borderBottom: '1px solid #223' };

function Rows({ rows }: { rows: Array<[string, ReactNode]> }): ReactNode {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td style={{ ...cell, color: '#8aa' }}>{k}</td>
            <td style={{ ...cell, textAlign: 'right' }}>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The open panel. It is loaded the first time the devtools are opened. */
export default function DevtoolsPanel({ engine, recorder, onClose }: { engine: GridEngine<never>; recorder: DevtoolsRecorder; onClose: () => void }): ReactNode {
  const [tab, setTab] = useState<Tab>('state');
  const { stats, log } = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot);
  return (
    <div style={box} role="region" aria-label="Cobalt Grid devtools">
      <div style={{ display: 'flex', gap: 4, padding: 4, borderBottom: '1px solid #3b4a5a' }}>
        {(['state', 'timings', 'events'] as Tab[]).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} style={{ font: 'inherit', fontWeight: tab === t ? 700 : 400 }}>
            {t}
          </button>
        ))}
        <button type="button" onClick={recorder.clear} style={{ font: 'inherit', marginLeft: 'auto' }}>
          clear
        </button>
        <button type="button" onClick={onClose} aria-label="Close devtools" style={{ font: 'inherit' }}>
          x
        </button>
      </div>
      <div style={{ overflow: 'auto' }} tabIndex={0}>
        {tab === 'state' && (
          <Rows rows={devtoolsStateRows(engine)} />
        )}
        {tab === 'timings' && (
          <Rows rows={devtoolsTimingRows(stats)} />
        )}
        {tab === 'events' &&
          (log.length === 0 ? (
            <p style={{ padding: 8 }}>Nothing yet.</p>
          ) : (
            <ol style={{ margin: 0, padding: '4px 8px', listStyle: 'none' }}>
              {log
                .slice()
                .reverse()
                .map((e, i) => (
                  <li key={log.length - i}>
                    <span style={{ color: '#8aa' }}>{(e.at / 1000).toFixed(2)}s</span> <strong>{e.kind}</strong> {e.text}
                  </li>
                ))}
            </ol>
          ))}
      </div>
    </div>
  );
}
