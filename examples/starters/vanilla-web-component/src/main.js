// The bundle registers <cobalt-grid> and has @cobalt-grid/core built in.
import '@cobalt-grid/web-components/bundle';
import { columns, rows } from './data.js';

const grid = document.getElementById('grid');

grid.columns = columns;
grid.rows = rows;

grid.addEventListener('cobalt-cell-edit', (event) => {
  document.getElementById('log').textContent = `Edited: ${JSON.stringify(event.detail)}`;
});
