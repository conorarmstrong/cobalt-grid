// Table definitions and seed data.
// Column keys here are the allow-list. Nothing from a request is ever pasted into SQL:
// a request key is looked up in this list and the stored column name is used instead.

import { charLength, isRealDate } from './values.js';
import { tables } from './tables-json.js';

const pad3 = (i) => String(i).padStart(3, '0');
const pad2 = (i) => String(i).padStart(2, '0');

function col(key, type, extra = {}) {
  return {
    key,
    type,
    nullable: true,
    editable: true,
    sortable: true,
    filterable: true,
    searchable: false,
    validate: null,
    ...extra,
  };
}

// The fixture the conformance checklist expects. See "The fixture" in docs/PROTOCOL.md.
export const conformanceTable = {
  name: 'cg_conformance',
  keyMode: 'both',
  columns: [
    col('name', 'text', {
      searchable: true,
      validate: (v) => (charLength(v) > 200 ? 'name is at most 200 characters' : null),
    }),
    col('qty', 'number', {
      validate: (v) =>
        Number.isInteger(v) && v >= -1000000000 && v <= 1000000000
          ? null
          : 'qty is a whole number from -1000000000 to 1000000000',
    }),
    col('amount', 'number'),
    col('active', 'boolean'),
    col('due', 'date', { validate: (v) => (isRealDate(v) ? null : 'due is not a real date') }),
    col('status', 'text', {
      searchable: true,
      validate: (v) => (['open', 'closed', 'held'].includes(v) ? null : 'status is open, closed, held or null'),
    }),
    col('code', 'text', { searchable: true, editable: false }),
  ],
  seed() {
    const rows = [];
    for (let i = 1; i <= 50; i += 1) {
      let status = null;
      if (i % 10 !== 0) status = i % 3 === 0 ? 'open' : i % 3 === 1 ? 'closed' : 'held';
      rows.push({
        key: `r${pad3(i)}`,
        values: {
          name: (i % 5 === 0 ? 'ROW ' : 'Row ') + pad3(i),
          qty: i,
          amount: i * 2.5,
          active: i % 2 === 1,
          due: `2026-03-${pad2(((i - 1) % 28) + 1)}`,
          status,
          code: `C-${pad3(i)}`,
        },
      });
    }
    return rows;
  },
};

const CUSTOMERS = ['Acme', 'Borealis', 'Cobalt Works', 'Delta Foods', 'Everline', 'Fathom', 'Granite', 'Harbour & Co'];
const PRODUCTS = ['Widget', 'Gadget', 'Bracket', 'Valve', 'Sensor', 'Cable', 'Panel', 'Filter'];
const STATUSES = ['new', 'packed', 'shipped', 'late'];

// The table the demo page uses.
export const ordersTable = {
  name: 'orders',
  // Client keys lead: the browser makes each new row's key. See "Row keys" in packages/sync/README.md.
  keyMode: 'client',
  columns: [
    col('customer', 'text', { searchable: true, validate: (v) => (v.length > 100 ? 'customer is at most 100 characters' : null) }),
    col('product', 'text', { searchable: true }),
    col('qty', 'number', {
      searchable: true,
      validate: (v) => (Number.isInteger(v) && v >= 0 && v <= 100000 ? null : 'qty is a whole number from 0 to 100000'),
    }),
    col('price', 'number', { validate: (v) => (v >= 0 ? null : 'price cannot be negative') }),
    col('shipped', 'boolean'),
    col('due', 'date', { validate: (v) => (isRealDate(v) ? null : 'due is not a real date') }),
    col('status', 'text', {
      validate: (v) => (STATUSES.includes(v) ? null : `status is one of ${STATUSES.join(', ')}`),
    }),
  ],
  seed() {
    const rows = [];
    for (let i = 1; i <= 200; i += 1) {
      rows.push({
        key: `o${pad3(i)}`,
        values: {
          customer: CUSTOMERS[i % CUSTOMERS.length],
          product: PRODUCTS[(i * 3) % PRODUCTS.length],
          qty: 1 + ((i * 7) % 40),
          price: Math.round((5 + ((i * 13) % 95) + (i % 4) * 0.25) * 100) / 100,
          shipped: i % 3 === 0,
          due: `2026-${pad2(1 + (i % 12))}-${pad2(1 + ((i * 5) % 28))}`,
          status: STATUSES[i % STATUSES.length],
        },
      });
    }
    return rows;
  },
};

// A small table that shows temporary keys. The server numbers new rows 1, 2, 3 and so on,
// as a database with an auto-increment column would, and sends each number as a string.
export const ticketsTable = {
  name: 'tickets',
  keyMode: 'server',
  columns: [
    col('title', 'text', { searchable: true, validate: (v) => (v.length > 100 ? 'title is at most 100 characters' : null) }),
    col('done', 'boolean'),
  ],
  seed() {
    return [1, 2, 3, 4, 5].map((i) => ({ key: String(i), values: { title: `Ticket ${i}`, done: i % 2 === 0 } }));
  },
};

export const limits = Object.freeze({ ...tables.limits, maxWait: 25 });
