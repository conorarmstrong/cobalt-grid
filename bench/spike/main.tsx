import React from 'react';
import { createRoot } from 'react-dom/client';
import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import { makeColumns, makeRows, ROW_HEIGHT, ZOOM, type Rec, type Variant } from './data';
import { ProtoGrid } from './proto/ProtoGrid';

const q = new URLSearchParams(location.search);
const impl = q.get('impl') === 'proto' ? 'proto' : 'react';
const variant = (q.get('variant') ?? 'plain') as Variant;
const height = Number(q.get('height') ?? window.innerHeight);
const probe = q.get('probe') === '1';
const strict = q.get('strict') === '1';
const bridge = q.get('bridge') === 'cell' ? 'cell' : 'row';

const rows: Rec[] = makeRows();
const columns = makeColumns(variant);

const grid =
  impl === 'proto' ? (
    <ProtoGrid rows={rows} columns={columns} rowHeight={ROW_HEIGHT} zoom={ZOOM} height={height} probe={probe} bridge={bridge} />
  ) : (
    <CobaltGrid<Rec>
      rows={rows}
      columns={columns}
      getRowId={(d) => d.id as number}
      rowHeight={ROW_HEIGHT}
      zoom={ZOOM}
      height={height}
      showToolbar={false}
      showStatusBar={false}
    />
  );

(window as unknown as { __ready: number }).__ready = performance.now();
createRoot(document.getElementById('root')!).render(strict ? <React.StrictMode>{grid}</React.StrictMode> : grid);
