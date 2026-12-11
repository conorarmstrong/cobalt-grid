import { expect, it } from 'vitest';
import { checkCalculatedColumn } from '../components/grid/calculatedColumns.js';

it('a column read by two routes is not a loop', () => {
  const columns = [{ key: 'price', title: 'Price' }, { key: 'qty', title: 'Qty' }];
  const total = { key: 'total', title: 'Total', expression: '{price} * {qty}' };
  expect(checkCalculatedColumn({ key: 'margin', title: 'Margin', expression: '{total} - {price}' }, columns, [total])).toBeNull();
});
