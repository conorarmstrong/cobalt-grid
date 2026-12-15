// Shared by every grid page: the seeded data and the column list. Every grid gets the same rows and the same 20 columns.
export type Row = Record<string, string | number>;

export const ROW_HEIGHT = 28;
export const HEADER_HEIGHT = 32;
export const COL_WIDTH = 120;
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;

export interface ColSpec {
  key: string;
  title: string;
  kind: 'text' | 'number';
}

const KIND: Record<string, 'text' | 'number'> = {
  id: 'number', name: 'text', country: 'text', score: 'number', amount: 'number', qty: 'number', city: 'text', department: 'text',
  status: 'text', email: 'text', code: 'text', region: 'text', notes: 'text', price: 'number', rating: 'number', age: 'number',
  tax: 'number', discount: 'number', balance: 'number', weight: 'number',
};
/** 20 columns. Name, country and score come early, so the columns the scenarios touch are in view without scrolling sideways. */
export const COLUMNS: ColSpec[] = Object.entries(KIND).map(([key, kind]) => ({ key, title: key[0].toUpperCase() + key.slice(1), kind }));

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES = [
  'Albania', 'Argentina', 'Australia', 'Austria', 'Belgium', 'Brazil', 'Canada', 'Chile', 'China', 'Colombia',
  'Croatia', 'Denmark', 'Egypt', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Iceland', 'India',
  'Indonesia', 'Ireland', 'Israel', 'Italy', 'Japan', 'Kenya', 'Mexico', 'Morocco', 'Netherlands', 'Norway',
  'Peru', 'Poland', 'Portugal', 'Romania', 'Spain', 'Sweden', 'Switzerland', 'Turkey', 'Vietnam', 'Zambia',
];
const FIRST = ['Alice', 'Bob', 'Carla', 'Dev', 'Elena', 'Femi', 'Grace', 'Hugo', 'Iris', 'Jon', 'Kira', 'Liam'];
const LAST = ['Archer', 'Brown', 'Cole', 'Diaz', 'Evans', 'Fox', 'Gray', 'Hale', 'Ito', 'Jones', 'Khan', 'Lopez'];

/** Rows are made from small pools of shared strings, so the heap holds the same strings for every grid. */
export function makeRows(n: number, seed = 42): Row[] {
  const rnd = mulberry32(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const names: string[] = [];
  for (const f of FIRST) for (const l of LAST) names.push(`${f} ${l}`);
  const cities = Array.from({ length: 200 }, (_, i) => `City ${i}`);
  const depts = Array.from({ length: 12 }, (_, i) => `Dept ${i}`);
  const statuses = ['Open', 'Closed', 'Pending', 'Blocked', 'Done'];
  const emails = Array.from({ length: 500 }, (_, i) => `user${i}@example.test`);
  const codes = Array.from({ length: 1000 }, (_, i) => `AB-${1000 + i}`);
  const regions = ['North', 'South', 'East', 'West', 'Central'];
  const notes = Array.from({ length: 300 }, (_, i) => `note ${i}`);
  const rows: Row[] = new Array(n);
  for (let i = 0; i < n; i++) {
    rows[i] = {
      id: i,
      name: pick(names),
      country: pick(COUNTRIES),
      city: pick(cities),
      department: pick(depts),
      status: pick(statuses),
      email: pick(emails),
      code: pick(codes),
      region: pick(regions),
      notes: pick(notes),
      score: Math.floor(rnd() * 1_000_000),
      amount: Math.round(rnd() * 1_000_000) / 100,
      qty: Math.floor(rnd() * 500),
      price: Math.round(rnd() * 100_000) / 100,
      rating: Math.floor(rnd() * 100) / 10,
      age: 18 + Math.floor(rnd() * 70),
      tax: Math.round(rnd() * 3000) / 100,
      discount: Math.round(rnd() * 5000) / 100,
      balance: Math.round(rnd() * 10_000_000) / 100 - 50_000,
      weight: Math.round(rnd() * 20_000) / 100,
    };
  }
  // Fixed first row: not Germany, and neither the lowest nor the highest score, so a sort or a filter must change it.
  if (n > 0) Object.assign(rows[0], { country: 'Albania', score: 500_000, name: 'Alice Archer' });
  return rows;
}

/** What the page exposes to the Playwright runner. Each grid page fills in `Adapter`. */
export interface Adapter {
  /** Start rendering the grid into the element. Does not wait. */
  mount(el: HTMLElement, rows: Row[]): void;
  /** True when a first data row is in the DOM. */
  ready(): boolean;
  scroller(): HTMLElement | null;
  /** Joined text of the first data row in view. */
  firstRowText(): string;
  headerEl(key: string): HTMLElement | null;
  cellEl(rowIndex: number, key: string): HTMLElement | null;
  /** Filter a text column by "contains" through the grid's own API. */
  setFilter(key: string, text: string): void;
  clearFilter(): void;
  /** Rows in the grid after the filter, when the grid can say. Used only to check the filter ran. */
  visibleRowCount?(): number | null;
}
