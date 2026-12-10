// The conformance fixture from docs/PROTOCOL.md, "The fixture".

export const TABLE = 'cg_conformance';

const col = (key, type, extra = {}) => ({
  key,
  type,
  nullable: true,
  editable: true,
  sortable: true,
  filterable: true,
  searchable: false,
  ...extra,
});

export const COLUMNS = [
  col('name', 'text', { searchable: true }),
  col('qty', 'number'),
  col('amount', 'number'),
  col('active', 'boolean'),
  col('due', 'date'),
  col('status', 'text', { searchable: true }),
  col('code', 'text', { editable: false, searchable: true }),
];

export const COLUMN_KEYS = COLUMNS.map((c) => c.key);

export const p = (i) => String(i).padStart(3, '0');

export function seedStatus(i) {
  if (i % 10 === 0) return null;
  return ['open', 'closed', 'held'][i % 3];
}

export function seedValues(i) {
  return {
    name: (i % 5 === 0 ? 'ROW ' : 'Row ') + p(i),
    qty: i,
    amount: i * 2.5,
    active: i % 2 === 1,
    due: '2026-03-' + String(((i - 1) % 28) + 1).padStart(2, '0'),
    status: seedStatus(i),
    code: 'C-' + p(i),
  };
}

export function seedRow(i) {
  return { key: 'r' + p(i), version: 1, values: seedValues(i) };
}

export const SEED = Array.from({ length: 50 }, (_, k) => seedRow(k + 1));

/** Seed keys r<from> to r<to>, inclusive. */
export const range = (from, to) => {
  const out = [];
  for (let i = from; i <= to; i++) out.push('r' + p(i));
  return out;
};

/** Seed keys for which pred(i) holds, in natural order. */
export const where = (pred) => SEED.map((_, k) => k + 1).filter(pred).map((i) => 'r' + p(i));
