import React from 'react';
import { createRoot } from 'react-dom/client';
import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import { makeColumns, makeRows, ROW_HEIGHT, ZOOM, type Rec, type Variant } from './data';
import { ProtoGrid } from './proto/ProtoGrid';

const q = new URLSearchParams(location.search);
// `react` is the React body, `dom` the same grid drawn by the shared body (`__renderer: { body: 'dom' }`), `proto` the step 0b spike
const impl = q.get('impl') === 'proto' ? 'proto' : q.get('impl') === 'dom' ? 'dom' : 'react';
const variant = (q.get('variant') ?? 'plain') as Variant;
const height = Number(q.get('height') ?? window.innerHeight);
const probe = q.get('probe') === '1';
const strict = q.get('strict') === '1';
const bridge = q.get('bridge') === 'cell' ? 'cell' : 'row';

// An app that draws with the shared body asks for its part before it builds its data, so the download overlaps that work
const partLoad = impl === 'dom' ? import('../../packages/react/src/components/lazyParts').then((m) => m.domBodyPart.load()) : null;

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
      {...(impl === 'dom' ? { __renderer: { body: 'dom' as const } } : null)}
    />
  );

(window as unknown as { __ready: number }).__ready = performance.now();
const mount = () => createRoot(document.getElementById('root')!).render(strict ? <React.StrictMode>{grid}</React.StrictMode> : grid);
// An app that draws with the shared body loads its part first, as one that renders on a server must, so the first draw is the shared body's
if (partLoad) void partLoad.then(mount);
else mount();
