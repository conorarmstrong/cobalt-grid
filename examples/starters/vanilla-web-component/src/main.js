// The bundle registers <cobalt-grid> and has @cobalt-grid/core built in.
import '@cobalt-grid/web-components/bundle';

const grid = document.getElementById('grid');

grid.columns = [
  { key: 'name', title: 'Name', sortable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', sortable: true },
  { key: 'price', title: 'Price', dataType: 'number', sortable: true },
  { key: 'total', title: 'Total', dataType: 'number' },
];

grid.rows = [
  { id: 1, name: 'Widgets', qty: 4, price: 2.5, total: '=B1*C1' },
  { id: 2, name: 'Gadgets', qty: 9, price: 10, total: '=B2*C2' },
  { id: 3, name: 'Sprockets', qty: 12, price: 0.75, total: '=B3*C3' },
];

grid.addEventListener('cobalt-cell-edit', (event) => {
  document.getElementById('log').textContent = `Edited: ${JSON.stringify(event.detail)}`;
});
