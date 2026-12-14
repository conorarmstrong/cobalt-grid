import { describe, expect, it } from 'vitest';
import { propertyLines, propertyText, readPath, readPropertyDraft, writePath, propertyLabel, propertyType } from '../internal/property-grid.js';

describe('property grid model', () => {
  it('reads and writes dotted paths, copying only what it changes', () => {
    const o = { a: 1, size: { w: 4, h: 3 }, keep: { x: 1 } };
    const next = writePath(o, 'size.w', 9);
    expect(next).toEqual({ a: 1, size: { w: 9, h: 3 }, keep: { x: 1 } });
    expect(next.keep).toBe(o.keep);
    expect(o.size.w).toBe(4);
    expect(readPath(next, 'size.w')).toBe(9);
    expect(readPath(next, 'size.q.z')).toBeUndefined();
    expect(writePath({}, 'a.b', 1)).toEqual({ a: { b: 1 } });
  });

  it('makes a label from a key, and a type from a value', () => {
    expect(propertyLabel('maxRows')).toBe('Max rows');
    expect(propertyLabel('size.line_height')).toBe('Line height');
    expect(propertyType({}, 3)).toBe('number');
    expect(propertyType({}, true)).toBe('boolean');
    expect(propertyType({}, new Date())).toBe('date');
    expect(propertyType({ options: ['a'] }, 'a')).toBe('select');
    expect(propertyType({ type: 'color' }, 'x')).toBe('color');
  });

  it('puts properties with no category first, then each category, leaving out closed ones', () => {
    const schema = { a: { category: 'One' }, b: {}, c: { category: 'Two' }, d: { category: 'One', readOnly: true } };
    const lines = propertyLines({ a: 1, b: 2, c: 3, d: 4 }, schema, new Set(['Two']), false);
    expect(lines.map((l) => (l.category ? `[${l.key}${l.open ? '' : ' closed'}]` : l.key))).toEqual(['b', '[One]', 'a', 'd', '[Two closed]']);
    expect(lines.find((l) => l.key === 'd')!.readOnly).toBe(true);
    expect(propertyLines({ a: 1 }, undefined, new Set(), true)[0].readOnly).toBe(true);
  });

  it('reads the text of an editor back into a value', () => {
    expect(readPropertyDraft('12', 'number', {}, 1)).toEqual({ ok: true, value: 12 });
    expect(readPropertyDraft('', 'number', {}, 1)).toEqual({ ok: true, value: null });
    expect(readPropertyDraft('x', 'number', {}, 1)).toEqual({ ok: false, message: '' });
    expect(readPropertyDraft('2024-01-02', 'date', {}, new Date())).toEqual({ ok: true, value: new Date('2024-01-02T00:00:00.000Z') });
    expect(readPropertyDraft('2', 'select', { options: [{ value: 2, label: 'Two' }] }, 1)).toEqual({ ok: true, value: 2 });
    expect(readPropertyDraft('99', 'number', { validate: (v) => ((v as number) > 50 ? 'Too long' : undefined) }, 1)).toEqual({ ok: false, message: 'Too long' });
  });

  it('shows a value as its label, its format or a date', () => {
    expect(propertyText({ options: [{ value: 2, label: 'Two' }] }, 'select', 2)).toBe('Two');
    expect(propertyText({ format: (v) => `${v}!` }, 'text', 'x')).toBe('x!');
    expect(propertyText({}, 'date', new Date('2024-05-06T00:00:00Z'))).toBe('2024-05-06');
    expect(propertyText({}, 'text', null)).toBe('');
  });
});
