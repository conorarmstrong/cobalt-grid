/**
 * Shared data generators for the performance showcase demos
 * (TradingDemo, MillionRowsDemo). Everything base-level is driven by a
 * seeded PRNG so the data looks identical on every visit.
 */

// ---------------------------------------------------------------- PRNG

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

/** Roughly bell shaped value in [-1, 1]. */
function bell(rng: () => number): number {
  return (rng() + rng() + rng() - 1.5) / 1.5;
}

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)];
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

// ---------------------------------------------------------------- Trading

export interface InstrumentRow {
  id: string;
  ticker: string;
  name: string;
  sector: string;
  exchange: string;
  last: number;
  bid: number;
  ask: number;
  spread: number;
  chg: number;
  chgPct: number;
  volume: number;
  vwap: number;
  mktCap: number;
  spark: number[];
  position: number;
  pnl: number;
}

const SECTORS = [
  'Technology',
  'Financials',
  'Health Care',
  'Energy',
  'Industrials',
  'Consumer Discretionary',
  'Consumer Staples',
  'Utilities',
  'Materials',
  'Real Estate',
  'Communication',
] as const;

const EXCHANGES = ['NYSE', 'NASDAQ', 'LSE', 'XETRA', 'TSE', 'ASX'] as const;

/** Well known names first, so the top of the blotter looks like a real desk. */
const BLUE_CHIPS: ReadonlyArray<readonly [string, string, number, number]> = [
  ['AAPL', 'Apple Inc', 0, 212],
  ['MSFT', 'Microsoft Corp', 0, 418],
  ['NVDA', 'NVIDIA Corp', 0, 128],
  ['AMZN', 'Amazon.com Inc', 5, 186],
  ['GOOGL', 'Alphabet Inc', 10, 176],
  ['META', 'Meta Platforms Inc', 10, 492],
  ['TSLA', 'Tesla Inc', 5, 248],
  ['JPM', 'JPMorgan Chase & Co', 1, 198],
  ['V', 'Visa Inc', 1, 276],
  ['UNH', 'UnitedHealth Group', 2, 512],
  ['XOM', 'Exxon Mobil Corp', 3, 113],
  ['JNJ', 'Johnson & Johnson', 2, 156],
  ['WMT', 'Walmart Inc', 6, 67],
  ['PG', 'Procter & Gamble', 6, 164],
  ['HD', 'Home Depot Inc', 5, 342],
  ['CVX', 'Chevron Corp', 3, 158],
  ['KO', 'Coca-Cola Co', 6, 62],
  ['PEP', 'PepsiCo Inc', 6, 171],
  ['COST', 'Costco Wholesale', 6, 818],
  ['NFLX', 'Netflix Inc', 10, 641],
  ['ADBE', 'Adobe Inc', 0, 548],
  ['CRM', 'Salesforce Inc', 0, 252],
  ['AMD', 'Advanced Micro Devices', 0, 154],
  ['INTC', 'Intel Corp', 0, 31],
  ['BAC', 'Bank of America', 1, 39],
  ['GS', 'Goldman Sachs Group', 1, 452],
  ['CAT', 'Caterpillar Inc', 4, 331],
  ['BA', 'Boeing Co', 4, 178],
  ['DIS', 'Walt Disney Co', 10, 101],
  ['PFE', 'Pfizer Inc', 2, 29],
  ['LLY', 'Eli Lilly and Co', 2, 782],
  ['NEE', 'NextEra Energy', 7, 71],
  ['LIN', 'Linde plc', 8, 438],
  ['AMT', 'American Tower Corp', 9, 198],
  ['ORCL', 'Oracle Corp', 0, 138],
  ['QCOM', 'Qualcomm Inc', 0, 204],
  ['MCD', "McDonald's Corp", 5, 258],
  ['NKE', 'Nike Inc', 5, 94],
  ['SBUX', 'Starbucks Corp', 5, 78],
  ['UPS', 'United Parcel Service', 4, 138],
];

const NAME_A = [
  'Northwind', 'Ardent', 'Cobalt', 'Meridian', 'Halcyon', 'Ironbridge', 'Sable', 'Pinnacle', 'Lumen', 'Granite',
  'Vantage', 'Harbor', 'Summit', 'Redwood', 'Atlas', 'Crestline', 'Evergreen', 'Falcon', 'Juniper', 'Kestrel',
  'Larkspur', 'Monarch', 'Nimbus', 'Orchard', 'Paragon', 'Quarry', 'Ridgeway', 'Stonebrook', 'Tidewater', 'Union',
  'Verdant', 'Westfield', 'Zenith', 'Alder', 'Beacon', 'Cascade', 'Driftwood', 'Elmstead', 'Foxhall', 'Glenmore',
];
const NAME_B = [
  'Systems', 'Holdings', 'Energy', 'Therapeutics', 'Financial', 'Logistics', 'Materials', 'Networks', 'Industries',
  'Semiconductor', 'Biosciences', 'Capital', 'Foods', 'Realty', 'Software', 'Media', 'Power', 'Mining', 'Retail',
  'Robotics', 'Insurance', 'Aerospace', 'Water', 'Pharma',
];
const NAME_C = ['Inc', 'Corp', 'plc', 'Group', 'Ltd', 'Co', 'AG', 'NV'];

/** Maps index to a unique 4 letter code. 7919 is coprime with 26^4 so this is a bijection. */
function syntheticTicker(index: number): string {
  const n = (index * 7919 + 13) % 456976;
  const a = n % 26;
  const b = Math.floor(n / 26) % 26;
  const c = Math.floor(n / 676) % 26;
  const d = Math.floor(n / 17576) % 26;
  return String.fromCharCode(65 + d, 65 + c, 65 + b, 65 + a);
}

export function generateInstruments(count: number, seed = 20240611): InstrumentRow[] {
  const rng = mulberry32(seed);
  const used = new Set<string>(BLUE_CHIPS.map((b) => b[0]));
  const rows: InstrumentRow[] = new Array(count);
  let synth = 0;

  for (let i = 0; i < count; i++) {
    let ticker: string;
    let name: string;
    let sectorIdx: number;
    let last: number;

    if (i < BLUE_CHIPS.length) {
      const [t, n, s, p] = BLUE_CHIPS[i];
      ticker = t;
      name = n;
      sectorIdx = s;
      last = p * (0.97 + rng() * 0.06);
    } else {
      do {
        ticker = syntheticTicker(synth++);
      } while (used.has(ticker));
      used.add(ticker);
      name = `${pick(NAME_A, rng)} ${pick(NAME_B, rng)} ${pick(NAME_C, rng)}`;
      sectorIdx = Math.floor(rng() * SECTORS.length);
      last = Math.exp(Math.log(3) + rng() * Math.log(300)); // 3 to 900, skewed low
    }

    last = Math.max(1.05, round(last, 2));
    const exchange = i < BLUE_CHIPS.length ? EXCHANGES[i % 2] : pick(EXCHANGES, rng);
    const chgPct = round(bell(rng) * 3.4, 2);
    const open = last / (1 + chgPct / 100);
    const chg = round(last - open, 2);
    const spreadBps = 1 + rng() * 7;
    const spread = Math.max(0.01, round((last * spreadBps) / 10000, 2));
    const bid = round(last - spread / 2, 2);
    const ask = round(bid + spread, 2);

    // Walk from the open to the last price in 30 steps
    const spark: number[] = new Array(30);
    let level = 0;
    const raw: number[] = new Array(30);
    for (let k = 0; k < 30; k++) {
      level += bell(rng);
      raw[k] = level;
    }
    const drift = raw[29];
    const vol = Math.max(Math.abs(last - open) * 0.25, last * 0.0015);
    for (let k = 0; k < 30; k++) {
      const bridge = open + ((last - open) * k) / 29;
      const noise = (raw[k] - (drift * k) / 29) * vol * 0.35;
      spark[k] = round(Math.max(0.5, bridge + noise), 2);
    }
    spark[29] = last;

    const volume = Math.round(Math.exp(10.5 + rng() * 5.2) / 100) * 100;
    const vwap = round(last * (1 + bell(rng) * 0.004), 2);
    const shares =
      i < BLUE_CHIPS.length
        ? 1e9 + rng() * 7e9
        : Math.exp(Math.log(2e7) + rng() * Math.log(100)); // 20M to 2B shares
    const mktCap = Math.round(Math.min(last * shares, i < BLUE_CHIPS.length ? 5e12 : 8e10) / 1e6) * 1e6;

    const holds = rng() < 0.45;
    const position = holds ? Math.round((rng() - 0.28) * 40) * 100 : 0;
    const avgCost = last * (1 + bell(rng) * 0.08);
    const pnl = round(position * (last - avgCost), 0);

    rows[i] = {
      id: ticker,
      ticker,
      name,
      sector: SECTORS[sectorIdx],
      exchange,
      last,
      bid,
      ask,
      spread,
      chg,
      chgPct,
      volume,
      vwap,
      mktCap,
      spark,
      position,
      pnl,
    };
  }
  rows.sort((a, b) => b.mktCap - a.mktCap);
  return rows;
}

export interface MarketTick {
  updates: Array<Partial<InstrumentRow> & { id: string }>;
  totals: InstrumentRow;
}

/**
 * Mutable market simulator. It owns the live numbers (typed arrays) so a tick
 * never has to read back from the grid, and emits sparse update objects that
 * are ready for `engine.applyTransaction({ update, merge: true })`.
 */
export class MarketSim {
  readonly count: number;
  private ids: string[];
  private last: Float64Array;
  private open: Float64Array;
  private volume: Float64Array;
  private pv: Float64Array;
  private pq: Float64Array;
  private position: Float64Array;
  private avgCost: Float64Array;
  private spreadBps: Float64Array;
  private mktCapShares: Float64Array;
  private spark: number[][];
  private pnl: Float64Array;
  private rng = mulberry32(777);
  private totalPnl = 0;
  private totalVolume = 0;
  private totalCap = 0;
  private totalsBase: InstrumentRow;
  totalUpdates = 0;

  constructor(rows: InstrumentRow[]) {
    const n = rows.length;
    this.count = n;
    this.ids = rows.map((r) => r.id);
    this.last = new Float64Array(n);
    this.open = new Float64Array(n);
    this.volume = new Float64Array(n);
    this.pv = new Float64Array(n);
    this.pq = new Float64Array(n);
    this.position = new Float64Array(n);
    this.avgCost = new Float64Array(n);
    this.spreadBps = new Float64Array(n);
    this.mktCapShares = new Float64Array(n);
    this.pnl = new Float64Array(n);
    this.spark = new Array(n);
    for (let i = 0; i < n; i++) {
      const r = rows[i];
      this.last[i] = r.last;
      this.open[i] = r.last - r.chg;
      this.volume[i] = r.volume;
      this.pq[i] = r.volume;
      this.pv[i] = r.volume * r.vwap;
      this.position[i] = r.position;
      this.avgCost[i] = r.position !== 0 ? r.last - r.pnl / r.position : r.last;
      this.spreadBps[i] = (r.spread / r.last) * 10000;
      this.mktCapShares[i] = r.mktCap / r.last;
      this.spark[i] = r.spark;
      this.pnl[i] = r.pnl;
      this.totalPnl += r.pnl;
      this.totalVolume += r.volume;
      this.totalCap += r.mktCap;
    }
    this.totalsBase = {
      id: 'totals',
      ticker: 'TOTAL',
      name: `${n.toLocaleString('en-US')} instruments`,
      sector: '',
      exchange: '',
      last: 0,
      bid: 0,
      ask: 0,
      spread: 0,
      chg: 0,
      chgPct: 0,
      volume: 0,
      vwap: 0,
      mktCap: 0,
      spark: [],
      position: 0,
      pnl: 0,
    };
  }

  totals(): InstrumentRow {
    return { ...this.totalsBase, volume: this.totalVolume, pnl: this.totalPnl, mktCap: this.totalCap };
  }

  /** Produce `n` row updates. Duplicate picks within one tick collapse into one object. */
  tick(n: number): MarketTick {
    const rng = this.rng;
    const picked = new Map<number, Partial<InstrumentRow> & { id: string }>();
    const total = this.count;
    for (let k = 0; k < n; k++) {
      // Skew towards the top of the book: liquid names tick far more often
      const skew = rng();
      const i = Math.min(total - 1, Math.floor(skew * skew * total));
      const px = this.last[i];
      const move = (rng() - 0.495) * px * 0.0009 + bell(rng) * px * 0.0004;
      let next = px + move;
      if (next < 0.5) next = 0.5;
      next = Math.round(next * 100) / 100;
      if (next === px) next = Math.round((px + (rng() < 0.5 ? -0.01 : 0.01)) * 100) / 100;
      this.last[i] = next;

      const lot = 100 * (1 + Math.floor(rng() * 6));
      this.volume[i] += lot;
      this.pv[i] += lot * next;
      this.pq[i] += lot;
      this.totalVolume += lot;

      const spread = Math.max(0.01, Math.round(((next * this.spreadBps[i]) / 10000) * 100) / 100);
      const bid = Math.round((next - spread / 2) * 100) / 100;
      const open = this.open[i];
      const pnlNext = Math.round(this.position[i] * (next - this.avgCost[i]));
      this.totalPnl += pnlNext - this.pnl[i];
      this.pnl[i] = pnlNext;
      const capNext = Math.round((next * this.mktCapShares[i]) / 1e6) * 1e6;
      this.totalCap += capNext - Math.round((px * this.mktCapShares[i]) / 1e6) * 1e6;

      const prev = this.spark[i];
      const sp = prev.slice(1);
      sp.push(next);
      this.spark[i] = sp;

      picked.set(i, {
        id: this.ids[i],
        last: next,
        bid,
        ask: Math.round((bid + spread) * 100) / 100,
        spread,
        chg: Math.round((next - open) * 100) / 100,
        chgPct: Math.round(((next - open) / open) * 10000) / 100,
        volume: this.volume[i],
        vwap: Math.round((this.pv[i] / this.pq[i]) * 100) / 100,
        mktCap: capNext,
        spark: sp,
        pnl: pnlNext,
      });
    }
    this.totalUpdates += picked.size;
    return { updates: Array.from(picked.values()), totals: this.totals() };
  }
}

// ---------------------------------------------------------------- One million rows

export interface BigRow {
  id: number;
  orderNo: string;
  customer: string;
  country: string;
  region: string;
  segment: string;
  category: string;
  product: string;
  channel: string;
  status: string;
  priority: number;
  quantity: number;
  unitPrice: number;
  discount: number;
  amount: number;
  margin: number;
  orderDate: string;
  shipDate: string;
  delivered: boolean;
  satisfaction: number;
  score: number;
}

const FIRST = [
  'Aoife', 'Liam', 'Priya', 'Mateo', 'Hannah', 'Kenji', 'Sofia', 'Omar', 'Chloe', 'Lukas', 'Amara', 'Noah',
  'Elena', 'Rahul', 'Grace', 'Tomas', 'Yuki', 'Isla', 'Marcus', 'Leila', 'Callum', 'Nadia', 'Felix', 'Ingrid',
  'Diego', 'Maeve', 'Hugo', 'Zara', 'Ethan', 'Freya', 'Arjun', 'Clara', 'Jonas', 'Mei', 'Sean', 'Tessa',
  'Viktor', 'Ruth', 'Pablo', 'Anya', 'Declan', 'Mira', 'Oscar', 'Nina', 'Idris', 'Wren', 'Pavel', 'Lena',
  'Ravi', 'Esme', 'Tariq', 'Greta', 'Joel', 'Sana', 'Bruno', 'Hana', 'Cian', 'Dalia', 'Remy', 'Orla',
];
const LAST = [
  'Murphy', 'Nair', 'Garcia', 'Schmidt', 'Okafor', 'Tanaka', 'Rossi', 'Haddad', 'Dubois', 'Novak', 'Walsh', 'Kim',
  'Silva', 'Johansson', 'Patel', 'Moreau', 'Kowalski', 'Byrne', 'Fischer', 'Mendes', 'Larsen', 'Sato', 'Costa',
  'Hughes', 'Ivanov', 'Khan', 'Brennan', 'Vargas', 'Lindqvist', 'Adeyemi', 'Romero', 'Ward', 'Petrov', 'Chen',
  'Doyle', 'Alvarez', 'Becker', 'Singh', 'Marsh', 'Ferrari', 'Nolan', 'Reyes', 'Holm', 'Ahmed', 'Quinn', 'Weber',
  'Bianchi', 'Carter', 'Yilmaz', 'Foley', 'Park', 'Santos', 'Evans', 'Meyer', 'Lopez', 'Gallagher', 'Ito', 'Ross',
];

const GEO: ReadonlyArray<readonly [string, string]> = [
  ['United States', 'North America'], ['Canada', 'North America'], ['Mexico', 'North America'],
  ['Brazil', 'South America'], ['Argentina', 'South America'], ['Chile', 'South America'],
  ['United Kingdom', 'Europe'], ['Ireland', 'Europe'], ['Germany', 'Europe'], ['France', 'Europe'],
  ['Spain', 'Europe'], ['Italy', 'Europe'], ['Netherlands', 'Europe'], ['Sweden', 'Europe'],
  ['Japan', 'Asia Pacific'], ['India', 'Asia Pacific'], ['Australia', 'Asia Pacific'], ['Singapore', 'Asia Pacific'],
  ['South Korea', 'Asia Pacific'], ['UAE', 'Middle East & Africa'], ['South Africa', 'Middle East & Africa'],
  ['Nigeria', 'Middle East & Africa'], ['Egypt', 'Middle East & Africa'], ['Kenya', 'Middle East & Africa'],
];

const SEGMENTS = ['Enterprise', 'Mid-market', 'SMB', 'Consumer'] as const;
const CHANNELS = ['Web', 'Partner', 'Field sales', 'Marketplace', 'Phone', 'Retail'] as const;
const STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Returned'] as const;

const CATALOGUE: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['Laptops', ['Ultrabook 14', 'Workstation 16', 'Chromebook 11', 'Rugged 13']],
  ['Monitors', ['Studio 27 4K', 'Ultrawide 34', 'Portable 15', 'Office 24']],
  ['Networking', ['Edge Router', 'Mesh Kit', '48-port Switch', 'Wi-Fi 7 Access Point']],
  ['Storage', ['NVMe 2TB', 'NAS 8-bay', 'Backup Drive 5TB', 'SD Card 512GB']],
  ['Audio', ['Studio Headphones', 'Conference Speaker', 'Wireless Earbuds', 'Podcast Mic']],
  ['Furniture', ['Standing Desk', 'Task Chair', 'Monitor Arm', 'Filing Cabinet']],
  ['Software', ['Analytics Seat', 'Backup Licence', 'Design Suite', 'Endpoint Security']],
  ['Cameras', ['Mirrorless Body', 'Action Cam', 'Security Dome', 'Webcam 4K']],
  ['Printers', ['Laser Mono', 'Colour MFP', 'Label Maker', 'Plotter 36in']],
  ['Phones', ['Flagship 6.7', 'Rugged Handset', 'Desk Phone', 'Satellite Phone']],
  ['Accessories', ['USB-C Dock', 'Mechanical Keyboard', 'Ergonomic Mouse', 'Cable Kit']],
  ['Power', ['UPS 1500VA', 'Surge Bar', 'GaN Charger', 'Solar Pack']],
];

export const BIG_CATEGORIES = CATALOGUE.map((c) => c[0]);

const DAY_MS = 86_400_000;
const DATE_START = Date.UTC(2021, 0, 1);
const DATE_TABLE: string[] = (() => {
  const out: string[] = new Array(1461 + 30);
  for (let d = 0; d < out.length; d++) out[d] = new Date(DATE_START + d * DAY_MS).toISOString().slice(0, 10);
  return out;
})();
const NAME_TABLE: string[] = (() => {
  const out: string[] = [];
  for (const f of FIRST) for (const l of LAST) out.push(`${f} ${l}`);
  return out;
})();
const PRODUCT_TABLE: ReadonlyArray<readonly [string, string]> = CATALOGUE.flatMap(([cat, items]) =>
  items.map((p) => [cat, p] as const)
);

export class BigDataGenerator {
  private rng = mulberry32(1_000_003);
  private next = 0;
  constructor(readonly total: number) {}

  get done(): boolean {
    return this.next >= this.total;
  }
  get produced(): number {
    return this.next;
  }

  /** Append up to `n` rows to `out`. Call repeatedly (yielding to the browser between calls). */
  fill(out: BigRow[], n: number): void {
    const rng = this.rng;
    const end = Math.min(this.total, this.next + n);
    for (let i = this.next; i < end; i++) {
      const geo = GEO[Math.floor(rng() * rng() * GEO.length)];
      const prod = PRODUCT_TABLE[Math.floor(rng() * PRODUCT_TABLE.length)];
      const quantity = 1 + Math.floor(rng() * rng() * 60);
      const unitPrice = Math.round((12 + Math.exp(rng() * 6.2)) * 100) / 100;
      const discount = Math.floor(rng() * rng() * 30) / 100;
      const amount = Math.round(quantity * unitPrice * (1 - discount) * 100) / 100;
      const margin = Math.round((0.08 + rng() * 0.36 - discount * 0.4) * 1000) / 1000;
      const day = Math.floor(rng() * 1461);
      const status = STATUSES[Math.floor(rng() * STATUSES.length)];
      const delivered = status === 'Delivered' || (status === 'Returned' && rng() < 0.7);
      out.push({
        id: i + 1,
        orderNo: `SO-${String(10_000_000 + i)}`,
        customer: NAME_TABLE[Math.floor(rng() * NAME_TABLE.length)],
        country: geo[0],
        region: geo[1],
        segment: SEGMENTS[Math.floor(rng() * SEGMENTS.length)],
        category: prod[0],
        product: prod[1],
        channel: CHANNELS[Math.floor(rng() * CHANNELS.length)],
        status,
        priority: 1 + Math.floor(rng() * 5),
        quantity,
        unitPrice,
        discount,
        amount,
        margin,
        orderDate: DATE_TABLE[day],
        shipDate: DATE_TABLE[day + 1 + Math.floor(rng() * 12)],
        delivered,
        satisfaction: delivered ? 40 + Math.floor(rng() * 61) : 0,
        score: Math.round(rng() * 1000) / 10,
      });
    }
    this.next = end;
  }
}

export const BIG_STATUSES = STATUSES;
export const BIG_SEGMENTS = SEGMENTS;
