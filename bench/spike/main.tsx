import { createRoot } from 'react-dom/client';
import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import { makeColumns, makeRows, ROW_HEIGHT, ZOOM, type Rec, type Variant } from './data';

const q = new URLSearchParams(location.search);
const variant = (q.get('variant') ?? 'plain') as Variant;
const height = Number(q.get('height') ?? window.innerHeight);

// An app that wants the live view at the first draw asks for its part before it builds its data, so the download overlaps that work
const partLoad = import('../../packages/react/src/components/lazyParts').then((m) => Promise.all([m.domLivePart.load(), m.domHeaderLivePart.load()]));

const rows: Rec[] = makeRows();
const columns = makeColumns(variant);

(window as unknown as { __ready: number }).__ready = performance.now();
// An app that loads the live views first draws them at once
void partLoad.then(() =>
  createRoot(document.getElementById('root')!).render(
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
  )
);
