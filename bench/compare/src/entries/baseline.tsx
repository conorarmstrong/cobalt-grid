import { createRoot } from 'react-dom/client';
import type { Adapter } from '../common';
import { install } from '../driver';

// No grid. React, the page driver and the generated rows only: what every other page adds a grid to.
const adapter: Adapter = {
  mount: (el) => createRoot(el).render(<div data-ready>react only</div>),
  ready: () => !!document.querySelector('[data-ready]'),
  scroller: () => null,
  firstRowText: () => '',
  headerEl: () => null,
  cellEl: () => null,
  setFilter: () => {},
  clearFilter: () => {},
};
install(adapter);
