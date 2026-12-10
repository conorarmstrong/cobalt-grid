// Formula references follow the visible grid, so columns here stay unsortable.
export const columns = [
  { key: 'name', title: 'Name', sortable: false },
  { key: 'qty', title: 'Qty', dataType: 'number', sortable: false },
  { key: 'price', title: 'Price', dataType: 'number', sortable: false },
  { key: 'total', title: 'Total', dataType: 'number', sortable: false },
];

export const rows = [
  { id: 1, name: 'Widgets', qty: 4, price: 2.5, total: '=B1*C1' },
  { id: 2, name: 'Gadgets', qty: 9, price: 10, total: '=B2*C2' },
  { id: 3, name: 'Sprockets', qty: 12, price: 0.75, total: '=B3*C3' },
];
