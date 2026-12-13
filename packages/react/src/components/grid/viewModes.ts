import { useEffect, useRef, useState } from 'react';
import type { GridEngine } from '@cobalt-grid/core';
import { viewModesPart } from '../lazyParts.js';
import type { ViewModesHandle, ViewModesOptions } from './viewModesPart.js';

// What the hook needs from the grid. The rest of the three modes loads with `viewModesPart`, the first
// time a grid sets `pageScroll`, `cardView` or `alignedGrids`.

/**
 * Starts the page scroll, the card view and the aligned grids when a prop asks for one. Returns true
 * while the grid is narrower than the card view's breakpoint, so it shows cards.
 */
export function useViewModes<T>(engine: GridEngine<T>, options: ViewModesOptions, elements: Record<'root' | 'viewport' | 'header' | 'bottom', React.RefObject<HTMLElement | null>>): boolean {
  const [cards, setCards] = useState(false);
  const handle = useRef<ViewModesHandle | null>(null);
  const wanted = Boolean(options.pageScroll || options.cardView || options.alignedGrids?.length);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void viewModesPart.load().then(
      (m) => {
        if (!live) return;
        handle.current = m.attachViewModes(
          {
            root: elements.root.current,
            viewport: elements.viewport.current,
            header: () => elements.header.current,
            bottom: () => elements.bottom.current,
            engine,
            setCards,
          },
          options
        );
      },
      () => undefined
    );
    return () => {
      live = false;
      handle.current?.dispose();
      handle.current = null;
      setCards(false);
    };
    // The options are read each render by `update`, so only the engine and whether a mode is wanted restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, wanted]);
  useEffect(() => handle.current?.update(options));
  return cards;
}
