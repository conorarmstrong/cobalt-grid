// node bench/columnar-spike/identity.mjs
// Awkward data through the page path and each way of sending rows. Every row, in order, and every group
// summary must match. Also round-trips the codec, and shows what a patch by identity misses.
import { isDeepStrictEqual } from 'node:util';
import { GridEngine, createEnterprisePipelineHook } from '../../packages/core/dist/index.js';
import { enterprisePart, pipelinePart } from '../../packages/core/dist/internal/lazy-parts.js';
import { createClock, createTransport } from './transport.mjs';
import { decodeChunk, encodeChunk, fieldsOf } from './codec.mjs';

await pipelinePart.preload();
await enterprisePart.preload();

const N = 20_000;
const pick = (list, i, step) => list[(i * step) % list.length];
const nums = [0, -0, 1, -1, 2, 10, NaN, Infinity, -Infinity, 1e21, 0.1, null, undefined, ''];
const words = ['item2', 'item10', 'Item2', 'a', 'A', 'á', 'ä', 'z', 'ch', 'h', 'c', 'č', 'i', 'İ', 'ı', 'éclair', 'eclair', 'ß', 'ss', '', ' x', '007', '7', 'a\uD800', '\uFEFFbom', '😀', null, undefined];
const mixed = [1, '1', '10', 2, true, false, new Date(0), new Date(NaN), 10n, { a: 1 }, [2], null, undefined, '', NaN, 'abc', -0];
const whens = [new Date('2024-03-09'), new Date('2023-01-01T12:00:00Z'), new Date(NaN), null, new Date(0)];
const rows = [];
for (let i = 0; i < N; i++) {
  const d = {
    id: i % 2 ? `r${i}` : i,
    num: pick(nums, i, 5),
    clean: (i * 7919) % 101,
    word: pick(words, i, 11),
    unique: `name ${(i * 104729) % 30011} é`,
    mixed: pick(mixed, i, 7),
    when: pick(whens, i, 3),
    plainWhen: new Date((i % 50) * 86_400_000),
    flag: i % 3 === 0,
    nest: { deep: i % 13 },
    group: `g${i % 7}`,
  };
  // Some rows lack a field altogether
  if (i % 17 === 0) delete d.num;
  if (i % 19 === 0) delete d.word;
  rows.push(d);
}
const columns = [
  { key: 'num', dataType: 'number', aggFunc: 'sum' },
  { key: 'clean', dataType: 'number', aggFunc: 'avg' },
  { key: 'word' },
  { key: 'cs', field: 'word', locale: 'cs' },
  { key: 'tr', field: 'word', locale: 'tr' },
  { key: 'unique' },
  { key: 'mixed' },
  { key: 'when', dataType: 'date' },
  { key: 'plainWhen', dataType: 'date', aggFunc: 'max' },
  { key: 'flag', dataType: 'boolean' },
  { key: 'deep', field: 'nest.deep', dataType: 'number' },
  { key: 'group' },
].map((c) => ({ title: c.key, ...c }));

// The codec alone: the decoded data must be the sent data, NaN, -0 and absent fields included
const fields = fieldsOf(columns);
const sent = rows.map((d) => ({ id: d.id, data: d }));
const back = [];
for (let from = 0; from < N; from += 977) decodeChunk(structuredClone(encodeChunk(sent, from, Math.min(from + 977, N), fields).chunk), back);
let badRows = 0;
for (let i = 0; i < N; i++) {
  const want = Object.fromEntries(fields.filter((f) => Object.hasOwn(rows[i], f)).map((f) => [f, rows[i][f]]));
  if (back[i].id !== rows[i].id || !isDeepStrictEqual(back[i].data, want)) badRows++;
}
console.log(`codec round trip: ${badRows} of ${N} rows differ`);

const snapshot = (e) => {
  const s = e.getState();
  return { count: s.filteredRowCount, rows: s.visibleRows.map((r) => (r.kind === 'group' ? [r.id, r.data] : r.id)) };
};
const make = (variant) => {
  const link = variant === 'page' ? null : createTransport({ variant, columns, clock: createClock(), chunkRows: 977 });
  const engine = new GridEngine({ rows, columns, getRowId: (d) => d.id, ...(link ? { sortWorker: { worker: link.worker, minRows: 1000, filter: true, group: true } } : {}) });
  engine.registerPipelineHook(createEnterprisePipelineHook());
  return { variant, engine, link };
};

const steps = [];
const reset = (e) => (e.setFilters([]), e.setQuickSearch(''), e.setGrouping({ columns: [] }));
for (const c of columns)
  for (const direction of ['asc', 'desc'])
    for (const nullsPosition of ['first', 'last']) steps.push([`sort ${c.key} ${direction} nulls ${nullsPosition}`, (e) => e.setSortModel([{ colKey: c.key, direction, nullsPosition }])]);
steps.push(['multi sort with duplicate keys', (e) => e.setSortModel([{ colKey: 'group', direction: 'desc' }, { colKey: 'flag', direction: 'asc' }, { colKey: 'clean', direction: 'asc' }])]);
for (const [colKey, operator, value, valueTo] of [
  ['num', 'gt', 0], ['num', 'equals', 0], ['num', 'isEmpty'], ['num', 'between', -1, 10], ['word', 'contains', 'a'], ['word', 'in', ['a', null, '7']],
  ['cs', 'startsWith', 'c'], ['tr', 'equals', 'i'], ['mixed', 'equals', '1'], ['mixed', 'isNotEmpty'], ['when', 'gte', '2023-01-01'], ['flag', 'equals', 'true'], ['deep', 'lt', 5],
])
  steps.push([`filter ${colKey} ${operator}`, (e) => e.setFilters([{ colKey, operator, value, valueTo }])]);
steps.push(['quick search', (e) => (e.setFilters([]), e.setQuickSearch('é 1'))]);
for (const by of [['group'], ['word', 'flag'], ['mixed'], ['num'], ['when'], ['deep']])
  steps.push([`group by ${by}`, (e) => (e.setQuickSearch(''), e.setGrouping({ columns: by, defaultExpanded: true }))]);
steps.push(['all three', (e) => (e.setGrouping({ columns: ['group'], defaultExpanded: true }), e.setFilters([{ colKey: 'clean', operator: 'gt', value: 20 }]), e.setSortModel([{ colKey: 'word', direction: 'asc' }]))]);
const edits = [['num', NaN], ['num', null], ['num', -0], ['word', 'zzz'], ['word', 'a\uD800'], ['mixed', 10n], ['mixed', undefined], ['when', new Date(NaN)], ['clean', 100], ['group', 'g0']];
edits.forEach(([colKey, value], i) => steps.push([`edit ${colKey} = ${String(value)}`, (e) => e.updateCell(i % 2 ? `r${i * 101}` : i * 100, colKey, value)]));

const page = make('page');
const others = ['clone', 'patch', 'chunk', 'columnar'].map(make);
const differ = Object.fromEntries(others.map((o) => [o.variant, []]));
let offPage = 0;
for (const [label, step] of steps) {
  step(page.engine);
  const want = snapshot(page.engine);
  for (const o of others) {
    step(o.engine);
    await o.link.placed();
    if (!isDeepStrictEqual(snapshot(o.engine), want)) differ[o.variant].push(label);
  }
}
console.log(`${steps.length} steps`);
for (const o of others) console.log(`${o.variant}: ${differ[o.variant].length} differ from the page`, differ[o.variant].slice(0, 12), JSON.stringify(o.link.stats));

// A value changed in place, then rows handed over again in a new array
for (const o of [page, ...others]) {
  reset(o.engine);
  o.engine.setSortModel([{ colKey: 'clean', direction: 'asc' }]);
  await o.link?.placed();
}
rows[5].clean = -5;
for (const o of [page, ...others]) {
  o.engine.setRows(rows.slice());
  await o.link?.placed();
}
for (const o of others) console.log(`changed in place, ${o.variant}: ${isDeepStrictEqual(snapshot(o.engine), snapshot(page.engine)) ? 'matches' : 'STALE'}`);
for (const o of others) o.link.terminate();
