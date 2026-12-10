// The few places where SQLite and PostgreSQL differ. The store and the query builder ask the
// dialect for these pieces and write everything else as plain SQL with `?` placeholders.
// The Postgres driver turns `?` into `$1`, `$2` and so on.

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';

export const sqliteDialect = Object.freeze({
  name: 'sqlite',
  intType: 'INTEGER',
  columnType: (type) => (type === 'text' || type === 'date' ? 'TEXT' : type === 'boolean' ? 'INTEGER' : 'REAL'),
  /** A value as a bound parameter. SQLite has no boolean, so it stores 1 and 0. */
  param: (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v),
  /** A stored value as a protocol value. */
  fromDb: (type, v) => (v === null || v === undefined ? null : type === 'boolean' ? v === 1 : v),
  /** Lower-case A to Z only, to match foldAscii in values.js. */
  lower: (x) => `lower(${x})`,
  /** The text compared byte by byte, so SQL order and JS order agree. */
  exact: (x) => x,
  find: (cell) => `instr(${cell}, ?)`,
  suffix: (cell) => `substr(${cell}, -?)`,
  numText: (x) => `cg_numtext(${x})`,
  boolText: (x) => `(CASE ${x} WHEN 1 THEN 'true' WHEN 0 THEN 'false' END)`,
  /** Appended to a SELECT that must lock the row for the rest of the transaction. */
  forUpdate: '',
  initLock: null,
});

export const postgresDialect = Object.freeze({
  name: 'postgres',
  intType: 'BIGINT',
  columnType: (type) => (type === 'text' || type === 'date' ? 'TEXT' : type === 'boolean' ? 'BOOLEAN' : 'DOUBLE PRECISION'),
  param: (v) => v,
  fromDb: (type, v) => (v === null || v === undefined ? null : v),
  // lower() in Postgres follows the database locale and folds more than A to Z.
  lower: (x) => `(translate(${x}, '${UPPER}', '${LOWER}') COLLATE "C")`,
  exact: (x) => `(${x} COLLATE "C")`,
  find: (cell) => `strpos(${cell}, ?)`,
  suffix: (cell) => `right(${cell}, ?)`,
  // float8 to text is the shortest round-trip form. Going through numeric removes any exponent.
  numText: (x) => `trim_scale((${x})::text::numeric)::text`,
  boolText: (x) => `(CASE WHEN ${x} THEN 'true' WHEN NOT ${x} THEN 'false' END)`,
  forUpdate: ' FOR UPDATE',
  initLock: 'SELECT pg_advisory_xact_lock(727274)',
});
