import { describe, it, expect } from 'vitest';
import { exportToPdfBytes, type ColumnDef, type GridRow } from '../index';
import { parseTrueType } from '../pdf-font';

// ---- A minimal valid TrueType font built in the test (no third-party font needed) ----

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

function buf(size: number, fill: (v: DataView) => void): Uint8Array {
  const b = new Uint8Array(size);
  fill(new DataView(b.buffer));
  return b;
}

/** Glyph 0 is .notdef, glyphs 1..n are boxes for `chars`, then one composite glyph that points at glyph 1. */
function buildFont(chars: string, opts: { format12?: boolean } = {}) {
  const cps = [...new Set([...chars].map((c) => c.codePointAt(0)!))].sort((a, b) => a - b);
  const box = (w: number) =>
    buf(36, (v) => {
      v.setInt16(0, 1);
      v.setInt16(6, w);
      v.setInt16(8, 700);
      v.setUint16(12, 3); // endPtsOfContours[0]
      v.setUint16(14, 0); // instructionLength
      for (let i = 0; i < 4; i++) v.setUint8(16 + i, 0x01);
      [0, w, 0, -w].forEach((d, i) => v.setInt16(20 + i * 2, d));
      [0, 0, 700, 0].forEach((d, i) => v.setInt16(28 + i * 2, d));
    });
  const glyphs: Uint8Array[] = [box(400), ...cps.map((_, i) => box(500 + i))];
  const composite = glyphs.length;
  glyphs.push(
    buf(18, (v) => {
      v.setInt16(0, -1);
      v.setUint16(10, 0x0003);
      v.setUint16(12, 1); // component glyph 1
    })
  );
  const numGlyphs = glyphs.length;
  const advances = glyphs.map((_, i) => (i === 0 ? 400 : 500 + (i - 1)));

  const glyf = concat(glyphs);
  const loca = buf((numGlyphs + 1) * 4, (v) => {
    let pos = 0;
    glyphs.forEach((g, i) => {
      v.setUint32(i * 4, pos);
      pos += g.length;
    });
    v.setUint32(numGlyphs * 4, pos);
  });
  const head = buf(54, (v) => {
    v.setUint32(0, 0x00010000);
    v.setUint32(12, 0x5f0f3cf5);
    v.setUint16(18, 1000);
    v.setInt16(36, 0);
    v.setInt16(38, 0);
    v.setInt16(40, 600);
    v.setInt16(42, 700);
    v.setInt16(50, 1);
  });
  const hhea = buf(36, (v) => {
    v.setInt16(4, 800);
    v.setInt16(6, -200);
    v.setUint16(34, numGlyphs);
  });
  const maxp = buf(32, (v) => {
    v.setUint32(0, 0x00010000);
    v.setUint16(4, numGlyphs);
  });
  const hmtx = buf(numGlyphs * 4, (v) => advances.forEach((a, i) => v.setUint16(i * 4, a)));

  const mapping = cps.map((cp, i) => [cp, i + 1] as const);
  let cmap: Uint8Array;
  if (opts.format12) {
    const sub = buf(16 + mapping.length * 12, (v) => {
      v.setUint16(0, 12);
      v.setUint32(4, 16 + mapping.length * 12);
      v.setUint32(12, mapping.length);
      mapping.forEach(([cp, gid], i) => {
        v.setUint32(16 + i * 12, cp);
        v.setUint32(20 + i * 12, cp);
        v.setUint32(24 + i * 12, gid);
      });
    });
    cmap = concat([buf(12, (v) => { v.setUint16(2, 1); v.setUint16(4, 3); v.setUint16(6, 10); v.setUint32(8, 12); }), sub]);
  } else {
    const bmp = mapping.filter(([cp]) => cp <= 0xffff);
    const seg = bmp.length + 1;
    const sub = buf(16 + seg * 8, (v) => {
      v.setUint16(0, 4);
      v.setUint16(2, 16 + seg * 8);
      v.setUint16(6, seg * 2);
      const endO = 14;
      const startO = endO + seg * 2 + 2;
      const deltaO = startO + seg * 2;
      bmp.forEach(([cp, gid], i) => {
        v.setUint16(endO + i * 2, cp);
        v.setUint16(startO + i * 2, cp);
        v.setUint16(deltaO + i * 2, (gid - cp) & 0xffff);
      });
      v.setUint16(endO + bmp.length * 2, 0xffff);
      v.setUint16(startO + bmp.length * 2, 0xffff);
      v.setUint16(deltaO + bmp.length * 2, 1);
    });
    cmap = concat([buf(12, (v) => { v.setUint16(2, 1); v.setUint16(4, 3); v.setUint16(6, 1); v.setUint32(8, 12); }), sub]);
  }

  const tables: Array<[string, Uint8Array]> = [
    ['cmap', cmap], ['glyf', glyf], ['head', head], ['hhea', hhea], ['hmtx', hmtx], ['loca', loca], ['maxp', maxp],
  ];
  const dir = buf(12 + tables.length * 16, (v) => {
    v.setUint32(0, 0x00010000);
    v.setUint16(4, tables.length);
  });
  let off = dir.length;
  const body: Uint8Array[] = [];
  tables.forEach(([name, data], i) => {
    for (let k = 0; k < 4; k++) dir[12 + i * 16 + k] = name.charCodeAt(k);
    const dv = new DataView(dir.buffer);
    dv.setUint32(12 + i * 16 + 8, off);
    dv.setUint32(12 + i * 16 + 12, data.length);
    const padded = new Uint8Array((data.length + 3) & ~3);
    padded.set(data);
    body.push(padded);
    off += padded.length;
  });
  return { bytes: concat([dir, ...body]), glyphOf: (c: string) => 1 + cps.indexOf(c.codePointAt(0)!), composite, numGlyphs };
}

// ---- A small PDF object reader ----

function readPdf(bytes: Uint8Array) {
  const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  const objs = new Map<number, string>();
  const offsets = new Map<number, number>();
  const re = /(\d+) 0 obj\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = text.indexOf('\nendobj\n', m.index);
    objs.set(Number(m[1]), text.slice(m.index + m[0].length, end));
    offsets.set(Number(m[1]), m.index);
  }
  // cross-reference table must point at every object
  const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
  const lines = text.slice(xref).split('\n');
  const size = Number(lines[1].split(' ')[1]);
  expect(size).toBe(objs.size + 1);
  for (let i = 1; i < size; i++) {
    expect(Number(lines[2 + i].slice(0, 10))).toBe(offsets.get(i));
  }
  const stream = (n: number) => {
    const body = objs.get(n)!;
    const len = Number(/\/Length (\d+)/.exec(body)![1]);
    const start = body.indexOf('stream\n') + 7;
    expect(body.slice(start + len, start + len + 10)).toBe('\nendstream');
    return body.slice(start, start + len);
  };
  return { text, objs, stream };
}

interface Row { name: string }
const col: ColumnDef<Row>[] = [{ key: 'name', title: 'Name' } as ColumnDef<Row>];
const mkRows = (...names: string[]): GridRow<Row>[] => names.map((name, i) => ({ id: String(i), data: { name }, kind: 'data' }));

/** Reads maxp, hmtx and loca straight from a font file that may lack a cmap. */
function tableInfo(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const t = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + i * 16;
    t.set(String.fromCharCode(...bytes.subarray(r, r + 4)), v.getUint32(r + 8));
  }
  return {
    numGlyphs: v.getUint16(t.get('maxp')! + 4),
    advance: (g: number) => v.getUint16(t.get('hmtx')! + g * 4),
    glyphLength: (g: number) => v.getUint32(t.get('loca')! + (g + 1) * 4) - v.getUint32(t.get('loca')! + g * 4),
  };
}

const GREEK = 'ΑΒΓαβγδ';
const CYRILLIC = 'Привет';
const CJK = '日本語';

describe('exportToPdfBytes with an embedded TrueType font', () => {
  const sample = `${GREEK}${CYRILLIC}${CJK}Name .?Page of0123456789`;
  const font = buildFont(sample);

  it('parses the test font', () => {
    const f = parseTrueType(font.bytes);
    expect(f.numGlyphs).toBe(font.numGlyphs);
    expect(f.unitsPerEm).toBe(1000);
    expect(f.glyphFor('α'.codePointAt(0)!)).toBe(font.glyphOf('α'));
    expect(f.glyphFor(0x1f600)).toBe(0);
    expect(f.advance(font.glyphOf('α'))).toBe(500 + (font.glyphOf('α') - 1));
  });

  it('embeds a Type0 / CIDFontType2 font with Identity-H and a ToUnicode map', () => {
    const pdf = readPdf(exportToPdfBytes(mkRows(GREEK, CYRILLIC, CJK), col, { title: 'Mixed', font: font.bytes }));
    const type0 = pdf.objs.get(3)!;
    expect(type0).toContain('/Subtype /Type0');
    expect(type0).toContain('/Encoding /Identity-H');
    const cid = pdf.objs.get(4)!;
    expect(cid).toContain('/Subtype /CIDFontType2');
    expect(cid).toContain('/CIDToGIDMap /Identity');
    expect(pdf.text).not.toContain('/Helvetica');

    const desc = pdf.objs.get(Number(/\/FontDescriptor (\d+) 0 R/.exec(cid)![1]))!;
    expect(desc).toContain('/FontFile2');
    expect(desc).toContain('/Flags 4');

    const toUni = pdf.stream(Number(/\/ToUnicode (\d+) 0 R/.exec(type0)![1]));
    for (const ch of GREEK + CYRILLIC + CJK) {
      const gid = font.glyphOf(ch).toString(16).toUpperCase().padStart(4, '0');
      const cp = ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
      expect(toUni).toContain(`<${gid}> <${cp}>`);
    }

    // Content stream shows glyph ids that map back to the original text.
    const content = pdf.stream(6 + 1);
    const back = new Map([...(GREEK + CYRILLIC + CJK)].map((c) => [font.glyphOf(c), c]));
    const shown = [...content.matchAll(/<([0-9a-f]+)> Tj/g)].map((m) =>
      (m[1].match(/.{4}/g) ?? []).map((h) => back.get(parseInt(h, 16)) ?? '_').join('')
    );
    expect(shown).toContain(GREEK);
    expect(shown).toContain(CYRILLIC);
    expect(shown).toContain(CJK);
  });

  it('subsets the font and keeps glyph indexes', () => {
    const pdf = readPdf(exportToPdfBytes(mkRows('αβ'), col, { title: 'T', font: font.bytes }));
    const cid = pdf.objs.get(4)!;
    const desc = pdf.objs.get(Number(/\/FontDescriptor (\d+) 0 R/.exec(cid)![1]))!;
    const file = pdf.stream(Number(/\/FontFile2 (\d+) 0 R/.exec(desc)![1]));
    const bytes = Uint8Array.from(file, (c) => c.charCodeAt(0));
    expect(bytes.length).toBeLessThan(font.bytes.length);
    const sub = tableInfo(bytes);
    // Characters of the table that are still in the subset keep their glyph indexes.
    expect(sub.numGlyphs).toBeLessThanOrEqual(font.numGlyphs);
    expect(sub.advance(font.glyphOf('α'))).toBe(500 + (font.glyphOf('α') - 1));
    // Whole-file checksum rule from the head table.
    let sum = 0;
    for (let i = 0; i < bytes.length; i += 4) sum = (sum + new DataView(bytes.buffer).getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });

  it('keeps components of composite glyphs in the subset', () => {
    const f = buildFont('ab');
    const parsed = parseTrueType(f.bytes);
    const sub = tableInfo(parsed.subset([f.composite]));
    expect(sub.numGlyphs).toBe(f.composite + 1);
    expect(sub.glyphLength(1)).toBeGreaterThan(0);
  });

  it('sets text from a format 12 cmap, including characters outside the BMP', () => {
    const f = buildFont('A\u{20BB7}', { format12: true });
    const parsed = parseTrueType(f.bytes);
    expect(parsed.glyphFor(0x20bb7)).toBe(f.glyphOf('\u{20BB7}'));
    const pdf = readPdf(exportToPdfBytes(mkRows('\u{20BB7}'), col, { title: 'A', font: f.bytes }));
    const toUni = pdf.stream(Number(/\/ToUnicode (\d+) 0 R/.exec(pdf.objs.get(3)!)![1]));
    expect(toUni).toContain('D842DFB7');
  });

  it('prints characters the font lacks as its question mark glyph', () => {
    const pdf = readPdf(exportToPdfBytes(mkRows('\u{1F600}'), col, { title: 'T', font: font.bytes }));
    const q = font.glyphOf('?').toString(16).padStart(4, '0');
    expect(pdf.stream(7)).toContain(`<${q}> Tj`);
  });

  it('falls back to the missing glyph when the font has no question mark', () => {
    const f = buildFont('AB');
    const pdf = readPdf(exportToPdfBytes(mkRows('\u{1F600}'), col, { title: 'AB', font: f.bytes }));
    expect(pdf.stream(7)).toContain('<0000> Tj');
  });

  it('fits and ellipsises using the font widths', () => {
    const wide: ColumnDef<Row>[] = [{ key: 'name', title: 'N', width: 40 } as ColumnDef<Row>];
    const long = '日本語'.repeat(60);
    const pdf = readPdf(exportToPdfBytes(mkRows(long), wide, { title: 'T', font: font.bytes }));
    const shown = [...pdf.stream(7).matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => m[1].length / 4);
    const row = shown[shown.length - 2];
    expect(row).toBeLessThan([...long].length + 3);
    const dot = font.glyphOf('.').toString(16).padStart(4, '0');
    expect(pdf.stream(7)).toContain(dot.repeat(3));
  });

  it('rejects data that is not a TrueType font', () => {
    expect(() => exportToPdfBytes(mkRows('a'), col, { title: 'T', font: new Uint8Array(40) })).toThrow(/invalid font/);
    const otto = new Uint8Array(40);
    otto.set([0x4f, 0x54, 0x54, 0x4f]);
    expect(() => exportToPdfBytes(mkRows('a'), col, { title: 'T', font: otto })).toThrow(/CFF/);
  });

  it('is unchanged without a font', () => {
    const a = exportToPdfBytes(mkRows('abc'), col, { title: 'T' });
    const b = exportToPdfBytes(mkRows('abc'), col, { title: 'T', font: undefined });
    expect(Array.from(b)).toEqual(Array.from(a));
    const text = new TextDecoder().decode(a);
    expect(text).toContain('/BaseFont /Helvetica ');
    expect(text).not.toContain('Type0');
  });
});

describe('cmap lookup cost', () => {
  it('looks up characters in a font with many cmap segments in bounded time', () => {
    // A format 4 cmap with one segment per character, as in a large CJK font.
    const chars = Array.from({ length: 15000 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('');
    const font = buildFont(chars);
    const f = parseTrueType(font.bytes);
    const last = 0x4e00 + 14999;
    const t = performance.now();
    let sum = 0;
    for (let i = 0; i < 100000; i++) sum += f.glyphFor(last - (i % 50));
    expect(sum).toBeGreaterThan(0);
    expect(f.glyphFor(last)).toBe(font.glyphOf(String.fromCodePoint(last)));
    expect(f.glyphFor(0x4e00 + 15000)).toBe(0);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
