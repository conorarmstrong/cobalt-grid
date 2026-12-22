// Rows as columns: typed arrays for numbers and dates, a dictionary or lengths plus UTF-8 bytes for text.
// Tags keep absent, undefined, null, NaN, -0 and mixed columns apart. Only the fields the columns read are sent.
const ABSENT = 0, UNDEF = 1, NUL = 2, NUM = 3, FALSE = 4, TRUE = 5, STR = 6, DATE = 7, OTHER = 8;
const encoder = new TextEncoder();
// ignoreBOM: a value that starts with U+FEFF must keep it
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

export function fieldsOf(columns) {
  const out = new Set();
  for (const c of columns) {
    const f = c.field ?? c.key;
    out.add(f);
    if (f.includes('.')) out.add(f.split('.')[0]);
  }
  return [...out];
}

function encodeColumn(n, get, transfer) {
  const tags = new Uint8Array(n);
  const nums = new Float64Array(n);
  const strs = [];
  const others = [];
  let numbers = 0, dates = 0, strings = 0, wellFormed = true;
  for (let i = 0; i < n; i++) {
    const v = get(i);
    if (v === ABSENT_VALUE) tags[i] = ABSENT;
    else if (typeof v === 'number') { tags[i] = NUM; nums[i] = v; numbers++; }
    else if (typeof v === 'string') { tags[i] = STR; strs.push(v); strings++; wellFormed &&= v.isWellFormed(); }
    else if (v === null) tags[i] = NUL;
    else if (v === undefined) tags[i] = UNDEF;
    else if (typeof v === 'boolean') tags[i] = v ? TRUE : FALSE;
    else if (v instanceof Date) { tags[i] = DATE; nums[i] = v.getTime(); dates++; }
    else { tags[i] = OTHER; others.push(v); }
  }
  if (numbers === n || dates === n) {
    transfer.push(nums.buffer);
    return { k: numbers === n ? 'f64' : 'date', nums };
  }
  if (strings === n) {
    const codes = new Uint32Array(n);
    const slot = new Map();
    let i = 0;
    for (; i < n && slot.size <= n >> 2; i++) {
      let c = slot.get(strs[i]);
      if (c === undefined) slot.set(strs[i], (c = slot.size));
      codes[i] = c;
    }
    if (i === n && slot.size <= n >> 2) {
      transfer.push(codes.buffer);
      return { k: 'dict', codes, dict: [...slot.keys()] };
    }
    // A lone surrogate does not survive UTF-8, so such a chunk goes as strings
    if (wellFormed) {
      const lengths = new Uint32Array(n);
      for (let j = 0; j < n; j++) lengths[j] = strs[j].length;
      const bytes = encoder.encode(strs.join(''));
      transfer.push(lengths.buffer, bytes.buffer);
      return { k: 'utf8', lengths, bytes };
    }
  }
  transfer.push(tags.buffer, nums.buffer);
  return { k: 'mixed', tags, nums, strs, others };
}

const ABSENT_VALUE = Symbol('absent');

/** Rows `from` to `to` of a `rows` message as columns, with the buffers to transfer. */
export function encodeChunk(rows, from, to, fields) {
  const n = to - from;
  const transfer = [];
  const ids = encodeColumn(n, (i) => rows[from + i].id, transfer);
  const cols = fields.map((f) =>
    encodeColumn(n, (i) => {
      const d = rows[from + i].data;
      return Object.hasOwn(d, f) ? d[f] : ABSENT_VALUE;
    }, transfer)
  );
  return { chunk: { n, fields, ids, cols }, transfer };
}

function decodeColumn(c, n, put) {
  if (c.k === 'f64') for (let i = 0; i < n; i++) put(i, c.nums[i]);
  else if (c.k === 'date') for (let i = 0; i < n; i++) put(i, new Date(c.nums[i]));
  else if (c.k === 'dict') for (let i = 0; i < n; i++) put(i, c.dict[c.codes[i]]);
  else if (c.k === 'utf8') {
    const text = decoder.decode(c.bytes);
    for (let i = 0, at = 0; i < n; i++) put(i, text.slice(at, (at += c.lengths[i])));
  } else {
    let s = 0, o = 0;
    for (let i = 0; i < n; i++) {
      const t = c.tags[i];
      if (t === NUM) put(i, c.nums[i]);
      else if (t === STR) put(i, c.strs[s++]);
      else if (t === NUL) put(i, null);
      else if (t === UNDEF) put(i, undefined);
      else if (t === TRUE || t === FALSE) put(i, t === TRUE);
      else if (t === DATE) put(i, new Date(c.nums[i]));
      else if (t === OTHER) put(i, c.others[o++]);
    }
  }
}

/** Appends the rows of a chunk to `out`, as the `{ id, data }` objects the existing handler takes. */
export function decodeChunk({ n, fields, ids, cols }, out) {
  const start = out.length;
  decodeColumn(ids, n, (i, id) => (out[start + i] = { id, data: {} }));
  cols.forEach((c, j) => {
    const f = fields[j];
    decodeColumn(c, n, (i, v) => (out[start + i].data[f] = v));
  });
}
