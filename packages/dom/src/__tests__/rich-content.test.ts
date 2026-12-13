import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, normalise, writeDom, writeHtml } from '../testing/index.js';
import { richContent, safeSrc } from '../features/rich-content.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'status', title: 'Status', dataType: 'badge', width: 100, options: [{ label: 'Open', value: 'open', color: '#3366ff' }] },
  { key: 'score', title: 'Score', dataType: 'progress', width: 120 },
  { key: 'stars', title: 'Stars', dataType: 'rating', width: 100 },
  { key: 'tags', title: 'Tags', dataType: 'tags', width: 100, options: [{ label: 'Red', value: 'r', color: '#f00' }] },
  { key: 'pic', title: 'Pic', dataType: 'image', width: 80 },
  { key: 'who', title: 'Who', dataType: 'avatar', width: 120 },
  { key: 'kind', title: 'Kind', dataType: 'select', width: 90, options: [{ label: 'Alpha', value: 'a' }] },
];
const row = (over: Rec = {}): Rec => ({ id: 1, status: 'open', score: 40, stars: 2.4, tags: ['r', 'x'], pic: 'https://example.com/a.png', who: 'Ada Lovelace', kind: 'a', ...over });
const model = (r: Rec) => buildModels(fakeEngine([r], COLS), [richContent as never])[0];
const cell = (r: Rec, key: string) => model(r).cells.find((c) => c.colKey === key)!;
const nodesOf = (r: Rec, key: string) => (cell(r, key).content as { nodes: Array<Record<string, unknown>> }).nodes;

describe('richContent', () => {
  it('is needed only when a column has one of its types', () => {
    const plain = fakeEngine([{ id: 1, a: 1 }], [{ key: 'a', title: 'A' }]).getState();
    expect(richContent.needed({} as never, plain as never)).toBe(false);
    expect(richContent.needed({} as never, fakeEngine([row()], COLS).getState() as never)).toBe(true);
    const framework = fakeEngine([row()], [{ key: 'status', title: 'S', dataType: 'sparkline' }]).getState();
    expect(richContent.needed({} as never, framework as never)).toBe(false);
  });

  it('draws a badge with its option label and colour, or the value without an option', () => {
    expect(nodesOf(row(), 'status')[0]).toMatchObject({ tag: 'span', cls: 'cg-badge', text: 'Open', style: { '--cg-badge-color': '#3366ff' } });
    expect(nodesOf(row({ status: 'zzz' }), 'status')[0]).toMatchObject({ text: 'zzz', style: undefined });
    expect(cell(row({ status: '' }), 'status').content.kind).toBe('empty');
  });

  it('draws a select cell as the option label', () => {
    expect(cell(row(), 'kind').content).toEqual({ kind: 'text', text: 'Alpha' });
  });

  it('clamps a progress value to 0 to 100 and names it for screen readers', () => {
    const n = nodesOf(row({ score: 150 }), 'score')[0] as { attrs: Record<string, string>; children: Array<{ text?: string; children?: Array<{ style: { width: string } }> }> };
    expect(n.attrs['aria-label']).toBe('100%');
    expect(n.children[1].text).toBe('100%');
    expect(n.children[0].children![0].style.width).toBe('100%');
  });

  it('rounds and clamps stars, with the locale label', () => {
    const n = nodesOf(row({ stars: 2.4 }), 'stars')[0] as { attrs: Record<string, string>; children: Array<{ text: string }> };
    expect(n.children.map((c) => c.text)).toEqual(['★★', '★★★']);
    expect(n.attrs['aria-label']).toBe('ratingLabel');
    expect((nodesOf(row({ stars: 9 }), 'stars')[0] as { children: Array<{ text: string }> }).children[1].text).toBe('');
  });

  it('draws tags with option labels and colours', () => {
    const list = nodesOf(row(), 'tags')[0] as { attrs: Record<string, string>; children: Array<{ text: string; style?: Record<string, string> }> };
    expect(list.attrs.role).toBe('list');
    expect(list.children.map((c) => c.text)).toEqual(['Red', 'x']);
    expect(list.children[0].style).toEqual({ '--cg-badge-color': '#f00' });
  });

  it('draws an image only for a safe address', () => {
    expect(nodesOf(row(), 'pic')[0]).toMatchObject({ tag: 'img', cls: 'cg-cell-image', attrs: { src: 'https://example.com/a.png' } });
    expect(cell(row({ pic: 'javascript:alert(1)' }), 'pic').content.kind).toBe('empty');
    expect(safeSrc('data:image/svg+xml,<svg/>')).toBeUndefined();
    expect(safeSrc('  /a.png ')).toBe('/a.png');
  });

  it('draws an avatar with initials when there is no picture', () => {
    const n = nodesOf(row(), 'who')[0] as { children: Array<{ text?: string }> };
    expect(n.children[0].text).toBe('AL');
    expect(n.children[1].text).toBe('Ada Lovelace');
  });

  it('gives a different key to a different output, so the patch is not skipped', () => {
    expect(cell(row({ status: 'open' }), 'status').key).not.toBe(cell(row({ status: 'zzz' }), 'status').key);
    expect(cell(row({ score: 40 }), 'score').key).not.toBe(cell(row({ score: 41 }), 'score').key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = model(row());
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});
