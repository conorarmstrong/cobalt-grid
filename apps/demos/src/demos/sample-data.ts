/**
 * Shared, deterministic sample data for the flagship demos:
 * spreadsheet models, a 20k row sales cube, an order book, an org tree and
 * customer accounts with orders. Pure TypeScript, no React, so the formula
 * models can be checked in plain Node.
 */

// ==================== PRNG AND HELPERS ====================

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(rand: () => number, items: ReadonlyArray<readonly [T, number]>): T {
  let total = 0;
  for (const [, w] of items) total += w;
  let r = rand() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r <= 0) return item;
  }
  return items[items.length - 1][0];
}

function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length) % items.length];
}

const FIRST_NAMES = [
  'Aoife', 'Liam', 'Maya', 'Noah', 'Priya', 'Mateo', 'Sofia', 'Daniel', 'Hana', 'Oscar',
  'Chiara', 'Tomas', 'Zara', 'Ethan', 'Ingrid', 'Rahul', 'Leila', 'Callum', 'Yuki', 'Marta',
  'Kofi', 'Elena', 'Jonas', 'Amara', 'Felix', 'Nadia', 'Rory', 'Beatriz', 'Sean', 'Anika',
  'Dmitri', 'Grace', 'Hugo', 'Isla', 'Kwame', 'Lucia', 'Mei', 'Niall', 'Olga', 'Pablo',
];

const LAST_NAMES = [
  'Byrne', 'Kowalski', 'Nakamura', 'Okafor', 'Silva', 'Murphy', 'Fischer', 'Haddad', 'Larsen', 'Moreau',
  'Patel', 'Rossi', 'Walsh', 'Novak', 'Ibrahim', 'Costa', 'Lindqvist', 'Chen', 'Doyle', 'Alvarez',
  'Bianchi', 'Kelly', 'Tanaka', 'Mensah', 'Schmidt', 'Brennan', 'Singh', 'Garcia', 'Hughes', 'Park',
  'Vance', 'Sullivan', 'Okonkwo', 'Reyes', 'Johansson', 'Nolan', 'Lopez', 'Cahill', 'Wagner', 'Das',
];

function personName(i: number): string {
  return `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 7 + Math.floor(i / FIRST_NAMES.length)) % LAST_NAMES.length]}`;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A1 style column letters for a zero based index (0 is A). */
export function colLetter(index: number): string {
  let s = '';
  let n = index;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

// ==================== SPREADSHEET MODELS ====================

export type SheetFmt = 'int' | 'cur' | 'cur2' | 'pct' | 'dec1' | 'text' | 'general';
export type SheetKind = 'section' | 'input' | 'line' | 'total' | 'kpi';
export type SheetCell = string | number | null;

/** One spreadsheet row. Cell values live under their column letter (A, B, C ...). */
export interface SheetRow {
  id: string;
  /** One based row number, as used in A1 references */
  n: number;
  kind: SheetKind;
  fmt: SheetFmt;
  [col: string]: SheetCell;
}

interface LineSpec {
  label: string;
  kind: SheetKind;
  fmt: SheetFmt;
  /** Cell for month m (0 is January). Return null for an empty cell. */
  month?: (m: number) => SheetCell;
  /** Value of the FY total column (N) */
  fy?: SheetCell;
  /** Optional value for column C on lookup table rows */
  extra?: SheetCell;
}

const SAAS_KEYS = [
  'secDrivers',
  'newCust',
  'newGrowth',
  'churn',
  'arpu',
  'uplift',
  'cogsPct',
  'payGrowth',
  'smPct',
  'hostPer',
  'secCust',
  'open',
  'added',
  'lost',
  'close',
  'rev',
  'revGrowth',
  'secPnl',
  'cogs',
  'gp',
  'gm',
  'payroll',
  'sm',
  'host',
  'ga',
  'opex',
  'ebitda',
  'ebitdaPct',
  'secCash',
  'capex',
  'cashOpen',
  'flow',
  'cashClose',
  'runway',
  'secSummary',
  'kRev',
  'kGm',
  'kEbitda',
  'kCust',
  'kChurn',
  'kRating',
  'kPeak',
  'kLow',
  'kLowMonth',
  'kPositive',
  'kCheck',
  'secBands',
  'band1',
  'band2',
  'band3',
  'band4',
  'band5',
] as const;

export type SaasKey = (typeof SAAS_KEYS)[number];

export interface SaasModel {
  rows: SheetRow[];
  /** Row id for a model line */
  idOf: (key: SaasKey) => string;
  /** One based row number for a model line */
  rowNumber: (key: SaasKey) => number;
}

const MONTH_COUNT = 12;
const FY_COL = colLetter(MONTH_COUNT + 1);

/** 12 month SaaS operating plan with live formulas. Row references are computed from the layout. */
export function buildSaasModel(): SaasModel {
  const rowOf = {} as Record<SaasKey, number>;
  SAAS_KEYS.forEach((k, i) => {
    rowOf[k] = i + 1;
  });

  const L = (m: number): string => colLetter(m + 1);
  const ref = (k: SaasKey, m: number): string => `${L(m)}${rowOf[k]}`;
  const fy = (k: SaasKey): string => `${FY_COL}${rowOf[k]}`;
  const rng = (k: SaasKey): string => `${L(0)}${rowOf[k]}:${L(MONTH_COUNT - 1)}${rowOf[k]}`;
  const sum = (k: SaasKey): string => `=SUM(${rng(k)})`;
  const avg = (k: SaasKey): string => `=AVERAGE(${rng(k)})`;
  /** Month 0 is a typed input, later months carry the previous month forward */
  const carry = (k: SaasKey, first: number) => (m: number): SheetCell => (m === 0 ? first : `=${ref(k, m - 1)}`);
  const first = (m: number, value: SheetCell): SheetCell => (m === 0 ? value : null);
  const section = (label: string): LineSpec => ({ label, kind: 'section', fmt: 'text' });

  const specs: Record<SaasKey, LineSpec> = {
    secDrivers: section('Drivers (blue cells are inputs)'),
    newCust: {
      label: 'New customers added',
      kind: 'input',
      fmt: 'int',
      month: (m) => (m === 0 ? 60 : `=ROUND(${ref('newCust', m - 1)}*(1+${ref('newGrowth', m)}),0)`),
      fy: sum('newCust'),
    },
    newGrowth: {
      label: 'New-logo growth, month on month',
      kind: 'input',
      fmt: 'pct',
      month: carry('newGrowth', 0.03),
      fy: avg('newGrowth'),
    },
    churn: {
      label: 'Monthly customer churn',
      kind: 'input',
      fmt: 'pct',
      month: carry('churn', 0.02),
      fy: avg('churn'),
    },
    arpu: {
      label: 'ARPU per customer per month',
      kind: 'input',
      fmt: 'cur2',
      month: (m) => (m === 0 ? 480 : `=ROUND(${ref('arpu', m - 1)}*(1+${ref('uplift', m)}),2)`),
      fy: avg('arpu'),
    },
    uplift: {
      label: 'Price uplift, month on month',
      kind: 'input',
      fmt: 'pct',
      month: carry('uplift', 0.005),
      fy: avg('uplift'),
    },
    cogsPct: {
      label: 'COGS as % of revenue',
      kind: 'input',
      fmt: 'pct',
      month: carry('cogsPct', 0.18),
      fy: avg('cogsPct'),
    },
    payGrowth: {
      label: 'Payroll growth, month on month',
      kind: 'input',
      fmt: 'pct',
      month: carry('payGrowth', 0.015),
      fy: avg('payGrowth'),
    },
    smPct: {
      label: 'Sales and marketing as % of revenue',
      kind: 'input',
      fmt: 'pct',
      month: carry('smPct', 0.22),
      fy: avg('smPct'),
    },
    hostPer: {
      label: 'Hosting cost per customer',
      kind: 'input',
      fmt: 'cur2',
      month: carry('hostPer', 9),
      fy: avg('hostPer'),
    },

    secCust: section('Customers and revenue'),
    open: {
      label: 'Opening customers',
      kind: 'line',
      fmt: 'int',
      month: (m) => (m === 0 ? 850 : `=${ref('close', m - 1)}`),
      fy: `=${ref('open', 0)}`,
    },
    added: {
      label: '+ New customers',
      kind: 'line',
      fmt: 'int',
      month: (m) => `=${ref('newCust', m)}`,
      fy: sum('added'),
    },
    lost: {
      label: '- Churned customers',
      kind: 'line',
      fmt: 'int',
      month: (m) => `=ROUND(${ref('open', m)}*${ref('churn', m)},0)`,
      fy: sum('lost'),
    },
    close: {
      label: 'Closing customers',
      kind: 'total',
      fmt: 'int',
      month: (m) => `=${ref('open', m)}+${ref('added', m)}-${ref('lost', m)}`,
      fy: `=${ref('close', MONTH_COUNT - 1)}`,
    },
    rev: {
      label: 'Recurring revenue (MRR)',
      kind: 'total',
      fmt: 'cur',
      month: (m) => `=ROUND(${ref('close', m)}*${ref('arpu', m)},0)`,
      fy: sum('rev'),
    },
    revGrowth: {
      label: 'Revenue growth, MoM (FY is compound)',
      kind: 'line',
      fmt: 'pct',
      month: (m) =>
        m === 0 ? null : `=IF(${ref('rev', m - 1)}=0,0,${ref('rev', m)}/${ref('rev', m - 1)}-1)`,
      fy: `=IFERROR((${ref('rev', MONTH_COUNT - 1)}/${ref('rev', 0)})^(1/${MONTH_COUNT - 1})-1,0)`,
    },

    secPnl: section('Profit and loss'),
    cogs: {
      label: 'Cost of goods sold',
      kind: 'line',
      fmt: 'cur',
      month: (m) => `=ROUND(${ref('rev', m)}*${ref('cogsPct', m)},0)`,
      fy: sum('cogs'),
    },
    gp: {
      label: 'Gross profit',
      kind: 'total',
      fmt: 'cur',
      month: (m) => `=${ref('rev', m)}-${ref('cogs', m)}`,
      fy: sum('gp'),
    },
    gm: {
      label: 'Gross margin',
      kind: 'line',
      fmt: 'pct',
      month: (m) => `=IF(${ref('rev', m)}=0,0,${ref('gp', m)}/${ref('rev', m)})`,
      fy: `=IF(${fy('rev')}=0,0,${fy('gp')}/${fy('rev')})`,
    },
    payroll: {
      label: 'Payroll',
      kind: 'line',
      fmt: 'cur',
      month: (m) => (m === 0 ? 205000 : `=ROUND(${ref('payroll', m - 1)}*(1+${ref('payGrowth', m)}),0)`),
      fy: sum('payroll'),
    },
    sm: {
      label: 'Sales and marketing',
      kind: 'line',
      fmt: 'cur',
      month: (m) => `=ROUND(${ref('rev', m)}*${ref('smPct', m)},0)`,
      fy: sum('sm'),
    },
    host: {
      label: 'Software and hosting',
      kind: 'line',
      fmt: 'cur',
      month: (m) => `=ROUND(${ref('close', m)}*${ref('hostPer', m)},0)`,
      fy: sum('host'),
    },
    ga: {
      label: 'General and admin',
      kind: 'line',
      fmt: 'cur',
      month: carry('ga', 50000),
      fy: sum('ga'),
    },
    opex: {
      label: 'Total operating expenses',
      kind: 'total',
      fmt: 'cur',
      month: (m) => `=SUM(${ref('payroll', m)}:${ref('ga', m)})`,
      fy: sum('opex'),
    },
    ebitda: {
      label: 'EBITDA',
      kind: 'total',
      fmt: 'cur',
      month: (m) => `=${ref('gp', m)}-${ref('opex', m)}`,
      fy: sum('ebitda'),
    },
    ebitdaPct: {
      label: 'EBITDA margin',
      kind: 'line',
      fmt: 'pct',
      month: (m) => `=IF(${ref('rev', m)}=0,0,${ref('ebitda', m)}/${ref('rev', m)})`,
      fy: `=IF(${fy('rev')}=0,0,${fy('ebitda')}/${fy('rev')})`,
    },

    secCash: section('Cash'),
    capex: {
      label: 'Capital expenditure',
      kind: 'line',
      fmt: 'cur',
      month: carry('capex', 20000),
      fy: sum('capex'),
    },
    cashOpen: {
      label: 'Opening cash',
      kind: 'line',
      fmt: 'cur',
      month: (m) => (m === 0 ? 1200000 : `=${ref('cashClose', m - 1)}`),
      fy: `=${ref('cashOpen', 0)}`,
    },
    flow: {
      label: 'Net cash flow (EBITDA less capex)',
      kind: 'line',
      fmt: 'cur',
      month: (m) => `=${ref('ebitda', m)}-${ref('capex', m)}`,
      fy: sum('flow'),
    },
    cashClose: {
      label: 'Closing cash',
      kind: 'total',
      fmt: 'cur',
      month: (m) => `=${ref('cashOpen', m)}+${ref('flow', m)}`,
      fy: `=${ref('cashClose', MONTH_COUNT - 1)}`,
    },
    runway: {
      label: 'Runway at current burn (months)',
      kind: 'line',
      fmt: 'dec1',
      month: (m) =>
        `=IF(${ref('flow', m)}>=0,"Self-funding",ROUND(${ref('cashClose', m)}/ABS(${ref('flow', m)}),1))`,
      fy: `=IF(COUNT(${rng('runway')})=0,"Self-funding",MIN(${rng('runway')}))`,
    },

    secSummary: section('Summary (formulas read from the plan above)'),
    kRev: {
      label: 'FY revenue',
      kind: 'kpi',
      fmt: 'cur',
      month: (m) => first(m, `=${fy('rev')}`),
    },
    kGm: {
      label: 'FY gross margin',
      kind: 'kpi',
      fmt: 'pct',
      month: (m) => first(m, `=${fy('gm')}`),
    },
    kEbitda: {
      label: 'FY EBITDA margin',
      kind: 'kpi',
      fmt: 'pct',
      month: (m) => first(m, `=${fy('ebitdaPct')}`),
    },
    kCust: {
      label: 'Customers at year end',
      kind: 'kpi',
      fmt: 'int',
      month: (m) => first(m, `=${ref('close', MONTH_COUNT - 1)}`),
    },
    kChurn: {
      label: 'Average monthly churn',
      kind: 'kpi',
      fmt: 'pct',
      month: (m) => first(m, `=AVERAGE(${rng('churn')})`),
    },
    kRating: {
      label: 'Churn health (VLOOKUP into the bands below)',
      kind: 'kpi',
      fmt: 'text',
      month: (m) =>
        first(m, `=VLOOKUP(${ref('kChurn', 0)},$B$${rowOf.band1}:$C$${rowOf.band5},2,TRUE)`),
    },
    kPeak: {
      label: 'Peak EBITDA month (INDEX style lookup)',
      kind: 'kpi',
      fmt: 'text',
      month: (m) =>
        first(m, `=TEXT(DATE(2026,MATCH(MAX(${rng('ebitda')}),${rng('ebitda')},0),1),"mmm")`),
    },
    kLow: {
      label: 'Lowest closing cash',
      kind: 'kpi',
      fmt: 'cur',
      month: (m) => first(m, `=MIN(${rng('cashClose')})`),
    },
    kLowMonth: {
      label: 'Month of lowest cash',
      kind: 'kpi',
      fmt: 'text',
      month: (m) =>
        first(m, `=TEXT(DATE(2026,MATCH(MIN(${rng('cashClose')}),${rng('cashClose')},0),1),"mmm")`),
    },
    kPositive: {
      label: 'Months with positive EBITDA',
      kind: 'kpi',
      fmt: 'int',
      month: (m) => first(m, `=COUNTIF(${rng('ebitda')},">0")`),
    },
    kCheck: {
      label: 'Model check: cash ties to cash flow',
      kind: 'kpi',
      fmt: 'text',
      month: (m) =>
        first(
          m,
          `=IF(ROUND(${fy('cashClose')}-(${ref('cashOpen', 0)}+${fy('flow')}),0)=0,"OK","Check cash")`
        ),
    },

    secBands: section('Churn bands (monthly churn at or above the threshold earns the rating)'),
    band1: { label: 'Band 1', kind: 'input', fmt: 'pct', month: (m) => (m === 0 ? 0 : null), extra: 'Excellent' },
    band2: { label: 'Band 2', kind: 'input', fmt: 'pct', month: (m) => (m === 0 ? 0.015 : null), extra: 'Good' },
    band3: { label: 'Band 3', kind: 'input', fmt: 'pct', month: (m) => (m === 0 ? 0.03 : null), extra: 'Watch' },
    band4: { label: 'Band 4', kind: 'input', fmt: 'pct', month: (m) => (m === 0 ? 0.05 : null), extra: 'At risk' },
    band5: { label: 'Band 5', kind: 'input', fmt: 'pct', month: (m) => (m === 0 ? 0.07 : null), extra: 'Critical' },
  };

  const rows: SheetRow[] = SAAS_KEYS.map((key, i) => {
    const spec = specs[key];
    const row: SheetRow = { id: `fm-${key}`, n: i + 1, kind: spec.kind, fmt: spec.fmt, A: spec.label };
    for (let m = 0; m < MONTH_COUNT; m++) {
      const v = spec.month ? spec.month(m) : null;
      if (v !== null) row[L(m)] = v;
    }
    if (spec.extra !== undefined) row[L(1)] = spec.extra;
    if (spec.fy !== undefined) row[FY_COL] = spec.fy;
    return row;
  });

  return {
    rows,
    idOf: (key) => `fm-${key}`,
    rowNumber: (key) => rowOf[key],
  };
}

// ---------- Function gallery ----------

export interface GalleryRow {
  id: string;
  /** Formula text without the leading equals sign (the live formula is in D) */
  C: string;
  [col: string]: string | number | null;
}

interface GalleryEntry {
  category: string;
  fn: string;
  formula: string;
  note: string;
}

/**
 * Sample data lives in F:J of the first rows. Every gallery formula reads from it
 * or from literals, so results are easy to check by eye.
 */
const GALLERY_DATA = {
  x: [12, 7, 3, 19, 8, 15, 4, 11],
  y: [25, 16, 9, 41, 18, 33, 10, 24],
  name: [
    'ada lovelace',
    'Grace Hopper',
    'alan turing',
    'Katherine Johnson',
    'Linus Torvalds',
    'margaret hamilton',
    'Dennis Ritchie',
    'Barbara Liskov',
  ],
  region: ['EMEA', 'AMER', 'APAC', 'LATAM'],
  price: [1200, 1450, 980, 760],
};

const GALLERY_ENTRIES: GalleryEntry[] = [
  { category: 'Math', fn: 'SUM', formula: 'SUM(F1:F8)', note: 'Adds the x column' },
  { category: 'Math', fn: 'ROUND', formula: 'ROUND(PI()*F1^2,2)', note: 'Area of a circle with radius x1' },
  { category: 'Math', fn: 'MOD', formula: 'MOD(F4,F1)', note: 'Remainder of 19 divided by 12' },
  { category: 'Math', fn: 'SQRT', formula: 'ROUND(SQRT(SUMSQ(F1:F3)),3)', note: 'Length of the first three x values' },
  { category: 'Math', fn: 'CEILING', formula: 'CEILING(F5*1.15,5)', note: 'Round 8 plus 15% up to a multiple of 5' },
  { category: 'Math', fn: 'SUMPRODUCT', formula: 'SUMPRODUCT(F1:F8,G1:G8)', note: 'Multiply x by y, then add' },
  { category: 'Math', fn: 'LCM', formula: 'LCM(F7,6)', note: 'Least common multiple of 4 and 6' },
  { category: 'Statistics', fn: 'AVERAGE', formula: 'AVERAGE(F1:F8)', note: 'Mean of x' },
  { category: 'Statistics', fn: 'MEDIAN', formula: 'MEDIAN(F1:F8)', note: 'Middle value of x' },
  { category: 'Statistics', fn: 'STDEV.S', formula: 'ROUND(STDEV.S(F1:F8),2)', note: 'Sample standard deviation' },
  { category: 'Statistics', fn: 'PERCENTILE', formula: 'PERCENTILE(F1:F8,0.9)', note: '90th percentile of x' },
  { category: 'Statistics', fn: 'CORREL', formula: 'ROUND(CORREL(F1:F8,G1:G8),4)', note: 'How closely y follows x' },
  { category: 'Statistics', fn: 'FORECAST', formula: 'ROUND(FORECAST(20,G1:G8,F1:F8),2)', note: 'Predict y when x is 20' },
  { category: 'Statistics', fn: 'RANK', formula: 'RANK(F5,F1:F8)', note: 'Where 8 ranks among x, largest first' },
  { category: 'Statistics', fn: 'COUNTIF', formula: 'COUNTIF(F1:F8,">10")', note: 'How many x values exceed 10' },
  { category: 'Text', fn: 'PROPER', formula: 'PROPER(H1)', note: 'Capitalise each word' },
  { category: 'Text', fn: 'LEFT', formula: 'UPPER(LEFT(H4,3))', note: 'First three letters, upper case' },
  { category: 'Text', fn: 'TEXTJOIN', formula: 'TEXTJOIN(", ",TRUE,H1:H3)', note: 'Join names with a delimiter' },
  { category: 'Text', fn: 'SUBSTITUTE', formula: 'SUBSTITUTE(H2," ","_")', note: 'Swap spaces for underscores' },
  { category: 'Text', fn: 'TEXTBEFORE', formula: 'PROPER(TEXTBEFORE(H6," "))', note: 'First name only' },
  { category: 'Text', fn: 'TEXT', formula: 'TEXT(1234567.891,"#,##0.00")', note: 'Format a number as text' },
  { category: 'Date', fn: 'TEXT', formula: 'TEXT(DATE(2026,12,25),"dddd d mmmm yyyy")', note: 'Day name for 25 Dec 2026' },
  { category: 'Date', fn: 'EDATE', formula: 'TEXT(EDATE(DATE(2026,1,31),1),"yyyy-mm-dd")', note: 'One month after 31 Jan, clipped to month end' },
  { category: 'Date', fn: 'NETWORKDAYS', formula: 'NETWORKDAYS(DATE(2026,1,1),DATE(2026,1,31))', note: 'Working days in January 2026' },
  { category: 'Date', fn: 'DATEDIF', formula: 'DATEDIF(DATE(2020,3,15),DATE(2026,12,10),"Y")', note: 'Whole years between two dates' },
  { category: 'Date', fn: 'WORKDAY', formula: 'TEXT(WORKDAY(DATE(2026,12,23),5),"ddd d mmm")', note: 'Five working days after 23 Dec' },
  { category: 'Lookup', fn: 'VLOOKUP', formula: 'VLOOKUP("APAC",I1:J4,2,FALSE)', note: 'Exact match on the region table' },
  { category: 'Lookup', fn: 'INDEX', formula: 'INDEX(J1:J4,MATCH("AMER",I1:I4,0))', note: 'INDEX and MATCH together' },
  { category: 'Lookup', fn: 'XLOOKUP', formula: 'XLOOKUP("LATAM",I1:I4,J1:J4,"n/a")', note: 'Modern lookup with a fallback' },
  { category: 'Lookup', fn: 'CHOOSE', formula: 'CHOOSE(2,"low","medium","high")', note: 'Pick by position' },
  { category: 'Logical', fn: 'IF', formula: 'IF(AVERAGE(F1:F8)>10,"above 10","10 or below")', note: 'Branch on the mean' },
  { category: 'Logical', fn: 'IFS', formula: 'IFS(F4>=15,"high",F4>=8,"mid",TRUE,"low")', note: 'First matching test wins' },
  { category: 'Logical', fn: 'IFERROR', formula: 'IFERROR(F1/0,"caught a divide by zero")', note: 'Replace an error with text' },
  { category: 'Logical', fn: 'SWITCH', formula: 'SWITCH(WEEKDAY(DATE(2026,12,25),2),6,"Saturday",7,"Sunday","weekday")', note: 'Match a value to a result' },
  { category: 'Financial', fn: 'PMT', formula: 'ROUND(PMT(0.06/12,360,-350000),2)', note: 'Monthly payment on a 350k 30 year loan at 6%' },
  { category: 'Financial', fn: 'FV', formula: 'ROUND(FV(0.05/12,120,-200),2)', note: 'Saving 200 a month for 10 years at 5%' },
  { category: 'Financial', fn: 'NPV', formula: 'ROUND(NPV(0.1,300,420,680)-1000,2)', note: 'Net present value of three inflows' },
  { category: 'Financial', fn: 'IRR', formula: 'ROUND(IRR({-1000,300,420,680}),4)', note: 'Internal rate of return' },
  { category: 'Financial', fn: 'SLN', formula: 'SLN(30000,3000,5)', note: 'Straight-line depreciation per year' },
  { category: 'Financial', fn: 'EFFECT', formula: 'ROUND(EFFECT(0.12,12),4)', note: '12% nominal compounded monthly' },
];

export const GALLERY_COLUMN_HELP = 'F to J hold sample data. Every formula reads from it or from literals.';

/** Rows for the function gallery sheet: A category, B function, C formula text, D live result, E note, F to J data */
export function buildFunctionGallery(): GalleryRow[] {
  const count = Math.max(GALLERY_ENTRIES.length, GALLERY_DATA.x.length);
  const rows: GalleryRow[] = [];
  for (let i = 0; i < count; i++) {
    const e = GALLERY_ENTRIES[i];
    const row: GalleryRow = { id: `fg-${i + 1}`, C: e ? e.formula : '' };
    if (e) {
      row.A = e.category;
      row.B = e.fn;
      row.D = `=${e.formula}`;
      row.E = e.note;
    }
    if (i < GALLERY_DATA.x.length) {
      row.F = GALLERY_DATA.x[i];
      row.G = GALLERY_DATA.y[i];
      row.H = GALLERY_DATA.name[i];
    }
    if (i < GALLERY_DATA.region.length) {
      row.I = GALLERY_DATA.region[i];
      row.J = GALLERY_DATA.price[i];
    }
    rows.push(row);
  }
  return rows;
}

// ==================== SALES CUBE (PIVOT DEMO) ====================

export interface SaleRow {
  id: string;
  region: string;
  country: string;
  channel: string;
  productLine: string;
  product: string;
  salesperson: string;
  quarter: string;
  month: string;
  units: number;
  revenue: number;
  cost: number;
  margin: number;
  marginPct: number;
}

interface CountrySpec {
  name: string;
  weight: number;
}

const REGIONS: ReadonlyArray<readonly [string, number, CountrySpec[]]> = [
  [
    'AMER',
    0.4,
    [
      { name: 'United States', weight: 0.7 },
      { name: 'Canada', weight: 0.14 },
      { name: 'Brazil', weight: 0.1 },
      { name: 'Mexico', weight: 0.06 },
    ],
  ],
  [
    'EMEA',
    0.36,
    [
      { name: 'United Kingdom', weight: 0.26 },
      { name: 'Germany', weight: 0.24 },
      { name: 'France', weight: 0.16 },
      { name: 'Ireland', weight: 0.12 },
      { name: 'Netherlands', weight: 0.12 },
      { name: 'United Arab Emirates', weight: 0.1 },
    ],
  ],
  [
    'APAC',
    0.24,
    [
      { name: 'Japan', weight: 0.3 },
      { name: 'Australia', weight: 0.26 },
      { name: 'India', weight: 0.2 },
      { name: 'Singapore', weight: 0.14 },
      { name: 'South Korea', weight: 0.1 },
    ],
  ],
];

const CHANNELS: ReadonlyArray<readonly [string, number, number]> = [
  ['Direct', 0.38, 0.08],
  ['Partner', 0.3, 0.18],
  ['Online', 0.2, 0.03],
  ['Retail', 0.12, 0.12],
];

interface ProductSpec {
  name: string;
  price: number;
  weight: number;
}

const PRODUCT_LINES: ReadonlyArray<readonly [string, number, ProductSpec[]]> = [
  [
    'Platform',
    0.3,
    [
      { name: 'Core Platform', price: 1200, weight: 0.45 },
      { name: 'Analytics Suite', price: 900, weight: 0.35 },
      { name: 'Data Connectors', price: 350, weight: 0.2 },
    ],
  ],
  [
    'Security',
    0.26,
    [
      { name: 'Identity Guard', price: 800, weight: 0.4 },
      { name: 'Threat Monitor', price: 1500, weight: 0.35 },
      { name: 'Audit Vault', price: 600, weight: 0.25 },
    ],
  ],
  [
    'Services',
    0.24,
    [
      { name: 'Implementation', price: 2500, weight: 0.35 },
      { name: 'Managed Support', price: 1100, weight: 0.4 },
      { name: 'Training', price: 450, weight: 0.25 },
    ],
  ],
  [
    'Hardware',
    0.2,
    [
      { name: 'Edge Gateway', price: 1900, weight: 0.4 },
      { name: 'Sensor Pack', price: 420, weight: 0.4 },
      { name: 'Rack Controller', price: 3200, weight: 0.2 },
    ],
  ],
];

/** Cost of goods as a share of list price, by product line */
const COST_RATIO: Record<string, number> = {
  Platform: 0.24,
  Security: 0.3,
  Services: 0.56,
  Hardware: 0.64,
};

const MONTH_WEIGHTS = [0.8, 0.85, 1.05, 0.95, 1.0, 1.1, 0.85, 0.8, 1.1, 1.05, 1.2, 1.55];

export const SALES_REGIONS = REGIONS.map(([name]) => name);

export function generateSales(count = 20000, seed = 20260): SaleRow[] {
  const rand = mulberry32(seed);
  // Two reps per country, named once so they stay stable across the data set
  const reps = new Map<string, [string, string]>();
  let repIndex = 3;
  for (const [, , countries] of REGIONS) {
    for (const c of countries) {
      reps.set(c.name, [personName(repIndex++), personName(repIndex++)]);
    }
  }
  const monthItems = MONTH_WEIGHTS.map((w, i) => [i, w] as const);
  const rows: SaleRow[] = [];
  for (let i = 0; i < count; i++) {
    const regionSpec = pickWeighted(rand, REGIONS.map(([n, w, c]) => [[n, c] as const, w] as const));
    const region = regionSpec[0];
    const country = pickWeighted(rand, regionSpec[1].map((c) => [c.name, c.weight] as const));
    const channel = pickWeighted(rand, CHANNELS.map(([n, w]) => [n, w] as const));
    const discount = CHANNELS.find(([n]) => n === channel)?.[2] ?? 0;
    const lineSpec = pickWeighted(rand, PRODUCT_LINES.map(([n, w, p]) => [[n, p] as const, w] as const));
    const productLine = lineSpec[0];
    const prod = pickWeighted(rand, lineSpec[1].map((p) => [p, p.weight] as const));
    const m = pickWeighted(rand, monthItems);
    const pair = reps.get(country) ?? [personName(0), personName(1)];
    const salesperson = rand() < 0.56 ? pair[0] : pair[1];
    const units = Math.min(60, 1 + Math.floor(-Math.log(1 - rand()) * 3));
    const revenue = Math.round(units * prod.price * (1 - discount) * (0.92 + 0.16 * rand()));
    const cost = Math.round(units * prod.price * (COST_RATIO[productLine] ?? 0.4) * (0.95 + 0.1 * rand()));
    const margin = revenue - cost;
    rows.push({
      id: `S${String(i + 1).padStart(5, '0')}`,
      region,
      country,
      channel,
      productLine,
      product: prod.name,
      salesperson,
      quarter: `Q${Math.floor(m / 3) + 1}`,
      month: `${String(m + 1).padStart(2, '0')} ${MONTH_ABBR[m]}`,
      units,
      revenue,
      cost,
      margin,
      marginPct: revenue === 0 ? 0 : margin / revenue,
    });
  }
  return rows;
}

// ==================== ORDER BOOK (IMPORT / EXPORT DEMO) ====================

export interface OrderBookRow {
  orderId: string;
  customer: string;
  region: string;
  orderDate: string;
  sku: string;
  qty: number;
  unitPrice: number;
  discount: number;
  /** Live formula, written as A1 positions over the visible rows */
  total: string;
  shipped: boolean;
  status: string;
}

const ORDER_CUSTOMERS: ReadonlyArray<readonly [string, string]> = [
  ['Halden Freight', 'EMEA'],
  ['Brightwater Foods', 'AMER'],
  ['Kestrel Aviation', 'EMEA'],
  ['Tanaka Robotics', 'APAC'],
  ['Marlow and Finch', 'EMEA'],
  ['Pinecrest Health', 'AMER'],
  ['Southern Cross Mining', 'APAC'],
  ['Alder Logistics', 'AMER'],
  ['Nordlys Energy', 'EMEA'],
  ['Lakeshore Credit Union', 'AMER'],
  ['Orchid Biotech', 'APAC'],
  ['Cartwright Retail', 'EMEA'],
];

const ORDER_SKUS: ReadonlyArray<readonly [string, number]> = [
  ['EG-200 Edge Gateway', 1900],
  ['SP-12 Sensor Pack', 420],
  ['RC-90 Rack Controller', 3200],
  ['CP-ENT Core Platform seat', 1200],
  ['TM-PRO Threat Monitor', 1500],
  ['MS-24 Managed Support', 1100],
];

const ORDER_STATUSES = ['Delivered', 'Delivered', 'In transit', 'Processing', 'Backordered'];

export function buildOrderBook(count = 48, seed = 4471): OrderBookRow[] {
  const rand = mulberry32(seed);
  const rows: OrderBookRow[] = [];
  const start = Date.UTC(2026, 8, 1);
  for (let i = 0; i < count; i++) {
    const [customer, region] = pick(rand, ORDER_CUSTOMERS);
    const [sku, list] = pick(rand, ORDER_SKUS);
    const day = new Date(start + Math.floor(rand() * 96) * 86400000);
    const status = pick(rand, ORDER_STATUSES);
    const n = i + 1;
    rows.push({
      orderId: `SO-${26000 + i * 3 + Math.floor(rand() * 3)}`,
      customer,
      region,
      orderDate: isoDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()),
      sku,
      qty: 1 + Math.floor(rand() * 24),
      unitPrice: list,
      discount: [0, 0, 0.05, 0.1, 0.15][Math.floor(rand() * 5)],
      total: `=ROUND(F${n}*G${n}*(1-H${n}),2)`,
      shipped: status === 'Delivered' || status === 'In transit',
      status,
    });
  }
  rows.sort((a, b) => a.orderDate.localeCompare(b.orderDate));
  // Row order changed after sorting, so rebuild the formulas against final positions
  return rows.map((r, i) => ({ ...r, total: `=ROUND(F${i + 1}*G${i + 1}*(1-H${i + 1}),2)` }));
}

export interface CustomerRecord {
  customer: string;
  region: string;
  tier: string;
  accountManager: string;
  customerSince: string;
  active: boolean;
}

export function buildCustomerList(): CustomerRecord[] {
  const tiers = ['Enterprise', 'Business', 'Business', 'Enterprise', 'Starter', 'Business'];
  return ORDER_CUSTOMERS.map(([customer, region], i) => ({
    customer,
    region,
    tier: tiers[i % tiers.length],
    accountManager: personName(i + 11),
    customerSince: isoDate(2018 + (i % 7), 1 + ((i * 5) % 12), 1 + ((i * 11) % 27)),
    active: i !== 4 && i !== 9,
  }));
}

export interface PriceListRecord {
  sku: string;
  listPrice: number;
  currency: string;
  leadTimeDays: number;
}

export function buildPriceList(): PriceListRecord[] {
  return ORDER_SKUS.map(([sku, listPrice], i) => ({
    sku,
    listPrice,
    currency: 'USD',
    leadTimeDays: [21, 7, 35, 0, 0, 3][i] ?? 0,
  }));
}

// ==================== ORG TREE ====================

export interface OrgNode {
  id: string;
  parentId: string | null;
  name: string;
  role: string;
  /** 0 company, 1 division, 2 department, 3 team, 4 person */
  level: number;
  location: string;
  headcount: number;
  budget: number;
  joined: string | null;
}

type OrgSpec = Record<string, Record<string, string[]>>;

const ORG_SPEC: OrgSpec = {
  Engineering: {
    Platform: ['Core Services', 'Data Infrastructure', 'Developer Experience'],
    'Product Engineering': ['Web App', 'Mobile', 'Integrations', 'Billing'],
    'Security and Reliability': ['Site Reliability', 'Application Security', 'Compliance Engineering'],
  },
  'Product and Design': {
    'Product Management': ['Growth', 'Core Product', 'Enterprise'],
    Design: ['Brand', 'Product Design', 'Research'],
    'Data Science': ['Analytics', 'Machine Learning'],
  },
  Revenue: {
    Sales: ['Enterprise Sales', 'Mid-Market', 'Partnerships', 'Sales Engineering'],
    Marketing: ['Demand Generation', 'Content', 'Events'],
    'Customer Success': ['Onboarding', 'Support', 'Account Management'],
  },
  Operations: {
    IT: ['Corporate IT', 'Workplace Systems'],
    'Procurement and Legal': ['Procurement', 'Legal Operations', 'Contracts'],
    Facilities: ['Dublin Campus', 'Remote Programme'],
  },
  'People and Finance': {
    Finance: ['Accounting', 'FP&A', 'Payroll'],
    People: ['Recruiting', 'People Partners', 'Learning'],
  },
};

const DIVISION_ROLES: Record<string, Array<readonly [string, number]>> = {
  Engineering: [
    ['Software Engineer', 112000],
    ['Senior Software Engineer', 142000],
    ['Staff Engineer', 175000],
    ['QA Engineer', 90000],
    ['DevOps Engineer', 128000],
  ],
  'Product and Design': [
    ['Product Manager', 134000],
    ['Product Designer', 108000],
    ['UX Researcher', 98000],
    ['Data Analyst', 96000],
    ['Data Scientist', 132000],
  ],
  Revenue: [
    ['Account Executive', 118000],
    ['Sales Development Rep', 72000],
    ['Solutions Engineer', 126000],
    ['Marketing Manager', 98000],
    ['Customer Success Manager', 92000],
  ],
  Operations: [
    ['IT Analyst', 78000],
    ['Procurement Specialist', 84000],
    ['Legal Counsel', 138000],
    ['Facilities Coordinator', 62000],
    ['Operations Analyst', 76000],
  ],
  'People and Finance': [
    ['Accountant', 88000],
    ['Financial Analyst', 94000],
    ['Recruiter', 82000],
    ['People Partner', 90000],
    ['Payroll Specialist', 70000],
  ],
};

const OFFICES = ['Dublin', 'London', 'Berlin', 'New York', 'Austin', 'Singapore', 'Remote'];
const OFFICE_WEIGHTS: ReadonlyArray<readonly [string, number]> = [
  ['Dublin', 0.28],
  ['London', 0.16],
  ['Berlin', 0.12],
  ['New York', 0.14],
  ['Austin', 0.1],
  ['Singapore', 0.07],
  ['Remote', 0.13],
];

/** Company, 5 divisions, 14 departments, 41 teams and about 300 people in five levels. */
export function buildOrgTree(seed = 90210): OrgNode[] {
  const rand = mulberry32(seed);
  const nodes: OrgNode[] = [];
  const byId = new Map<string, OrgNode>();
  const add = (n: OrgNode): OrgNode => {
    nodes.push(n);
    byId.set(n.id, n);
    return n;
  };

  add({
    id: 'org',
    parentId: null,
    name: 'Meridian Systems',
    role: 'Company',
    level: 0,
    location: 'Dublin',
    headcount: 0,
    budget: 0,
    joined: null,
  });

  let personSeq = 0;
  let divIdx = 0;
  for (const [division, departments] of Object.entries(ORG_SPEC)) {
    divIdx++;
    const divId = `div-${divIdx}`;
    add({ id: divId, parentId: 'org', name: division, role: 'Division', level: 1, location: '', headcount: 0, budget: 0, joined: null });
    let deptIdx = 0;
    for (const [dept, teams] of Object.entries(departments)) {
      deptIdx++;
      const deptId = `${divId}-d${deptIdx}`;
      add({ id: deptId, parentId: divId, name: dept, role: 'Department', level: 2, location: '', headcount: 0, budget: 0, joined: null });
      let teamIdx = 0;
      for (const team of teams) {
        teamIdx++;
        const teamId = `${deptId}-t${teamIdx}`;
        add({ id: teamId, parentId: deptId, name: team, role: 'Team', level: 3, location: '', headcount: 0, budget: 0, joined: null });
        const size = 5 + Math.floor(rand() * 6);
        const roles = DIVISION_ROLES[division];
        for (let p = 0; p < size; p++) {
          personSeq++;
          const isLead = p === 0;
          const [roleName, base] = isLead ? ['Team Lead', 150000] : pick(rand, roles);
          const salary = Math.round((base * (0.9 + rand() * 0.25) * 1.22) / 500) * 500;
          add({
            id: `p-${personSeq}`,
            parentId: teamId,
            name: personName(personSeq + 40),
            role: roleName,
            level: 4,
            location: pickWeighted(rand, OFFICE_WEIGHTS),
            headcount: 1,
            budget: salary,
            joined: isoDate(2015 + Math.floor(rand() * 11), 1 + Math.floor(rand() * 12), 1 + Math.floor(rand() * 27)),
          });
        }
      }
    }
  }

  // Roll headcount and budget up, and give each group its most common office
  const children = new Map<string, OrgNode[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const list = children.get(n.parentId);
    if (list) list.push(n);
    else children.set(n.parentId, [n]);
  }
  const rollUp = (n: OrgNode): void => {
    const kids = children.get(n.id);
    if (!kids) return;
    const tally = new Map<string, number>();
    let head = 0;
    let budget = 0;
    for (const k of kids) {
      rollUp(k);
      head += k.headcount;
      budget += k.budget;
      if (k.location) tally.set(k.location, (tally.get(k.location) ?? 0) + k.headcount);
    }
    n.headcount = head;
    n.budget = budget;
    let best = '';
    let bestCount = -1;
    for (const [loc, c] of tally) {
      if (c > bestCount) {
        best = loc;
        bestCount = c;
      }
    }
    n.location = best || OFFICES[0];
  };
  rollUp(byId.get('org') as OrgNode);
  return nodes;
}

// ==================== CUSTOMER ACCOUNTS AND ORDERS ====================

export interface AccountRecord {
  id: string;
  name: string;
  industry: string;
  tier: string;
  country: string;
  owner: string;
  seats: number;
  arr: number;
  health: number;
  renewal: string;
  status: string;
}

export interface AccountOrder {
  id: string;
  orderDate: string;
  product: string;
  qty: number;
  unitPrice: number;
  amount: number;
  status: string;
}

const ACCOUNT_PREFIXES = [
  'Northwind', 'Helio', 'Kestrel', 'Blackthorn', 'Aurora', 'Cedar', 'Fjord', 'Granite', 'Harbour', 'Ironbridge',
  'Juniper', 'Larch', 'Meridian', 'Nimbus', 'Orchard', 'Quartz', 'Redwood', 'Saffron', 'Tidewater', 'Umber',
];
const ACCOUNT_SUFFIXES = [
  'Logistics', 'Bank', 'Health', 'Foods', 'Energy', 'Retail', 'Robotics', 'Insurance', 'Media', 'Labs', 'Mining', 'Airlines',
];
const ACCOUNT_INDUSTRIES: Record<string, string> = {
  Logistics: 'Transport', Bank: 'Financial services', Health: 'Healthcare', Foods: 'Consumer goods',
  Energy: 'Utilities', Retail: 'Retail', Robotics: 'Manufacturing', Insurance: 'Financial services',
  Media: 'Media', Labs: 'Life sciences', Mining: 'Resources', Airlines: 'Transport',
};
const ACCOUNT_COUNTRIES = [
  'United States', 'United Kingdom', 'Germany', 'Ireland', 'France', 'Canada', 'Australia', 'Japan', 'Netherlands', 'Singapore',
];
const ACCOUNT_OWNERS = Array.from({ length: 8 }, (_, i) => personName(i + 21));

const ORDER_PRODUCTS: ReadonlyArray<readonly [string, number]> = [
  ['Core Platform seats', 96],
  ['Analytics Suite', 1800],
  ['Threat Monitor', 1500],
  ['Managed Support', 1100],
  ['Implementation', 2500],
  ['Training day', 900],
  ['Edge Gateway', 1900],
  ['Audit Vault', 600],
];

export function buildAccounts(count = 200, seed = 31337): AccountRecord[] {
  const rand = mulberry32(seed);
  const combos: Array<readonly [string, string]> = [];
  for (const p of ACCOUNT_PREFIXES) for (const s of ACCOUNT_SUFFIXES) combos.push([p, s]);
  for (let i = combos.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [combos[i], combos[j]] = [combos[j], combos[i]];
  }
  const accounts: AccountRecord[] = [];
  for (let i = 0; i < count; i++) {
    const [prefix, suffix] = combos[i];
    const tier = pickWeighted(rand, [['Enterprise', 0.22], ['Business', 0.46], ['Starter', 0.32]] as const);
    const seats = tier === 'Enterprise' ? 180 + Math.floor(rand() * 900) : tier === 'Business' ? 30 + Math.floor(rand() * 150) : 3 + Math.floor(rand() * 27);
    const arrPerSeat = tier === 'Enterprise' ? 1050 : tier === 'Business' ? 1250 : 1450;
    const arr = Math.round((seats * arrPerSeat * (0.85 + rand() * 0.3)) / 100) * 100;
    const health = Math.round(35 + rand() * 65);
    const status = health < 50 ? 'At risk' : rand() < 0.1 ? 'Onboarding' : 'Active';
    accounts.push({
      id: `ACC-${1001 + i}`,
      name: `${prefix} ${suffix}`,
      industry: ACCOUNT_INDUSTRIES[suffix],
      tier,
      country: pick(rand, ACCOUNT_COUNTRIES),
      owner: pick(rand, ACCOUNT_OWNERS),
      seats,
      arr,
      health,
      renewal: isoDate(2027, 1 + Math.floor(rand() * 12), 1 + Math.floor(rand() * 27)),
      status,
    });
  }
  return accounts;
}

const orderCache = new Map<string, AccountOrder[]>();

/** Orders for an account. Cached so the same array identity is returned on every call. */
export function ordersForAccount(account: AccountRecord): AccountOrder[] {
  const cached = orderCache.get(account.id);
  if (cached) return cached;
  let seed = 0;
  for (let i = 0; i < account.id.length; i++) seed = (seed * 31 + account.id.charCodeAt(i)) >>> 0;
  const rand = mulberry32(seed);
  const count = 3 + Math.floor(rand() * 6);
  const discount = account.tier === 'Enterprise' ? 0.82 : account.tier === 'Business' ? 0.92 : 1;
  const orders: AccountOrder[] = [];
  for (let k = 0; k < count; k++) {
    const [product, list] = pick(rand, ORDER_PRODUCTS);
    const qty = product === 'Core Platform seats' ? Math.max(5, Math.round(account.seats * (0.1 + rand() * 0.5))) : 1 + Math.floor(rand() * 6);
    const unitPrice = Math.round(list * discount);
    const monthsAgo = Math.floor(rand() * 23);
    const date = new Date(Date.UTC(2026, 11, 1 - monthsAgo * 30));
    const age = monthsAgo;
    const status = age > 2 ? 'Paid' : pickWeighted(rand, [['Paid', 0.5], ['Open', 0.35], ['Overdue', 0.15]] as const);
    orders.push({
      id: `SO-${account.id.slice(4)}-${k + 1}`,
      orderDate: isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, Math.min(28, date.getUTCDate())),
      product,
      qty,
      unitPrice,
      amount: qty * unitPrice,
      status,
    });
  }
  orders.sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  orderCache.set(account.id, orders);
  return orders;
}
