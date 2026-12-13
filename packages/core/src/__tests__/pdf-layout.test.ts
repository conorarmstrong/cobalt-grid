import { describe, it, expect } from 'vitest';
import { deflateSync } from 'node:zlib';
import { exportToPdfBytes, type ColumnDef, type GridRow } from '../index';
import { bidiVisual, shapeArabic } from '../pdf-bidi';
import { buildFont } from './helpers/test-font';

interface Row { name: string; qty: number }
const cols: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name' } as ColumnDef<Row>,
  { key: 'qty', title: 'Qty', dataType: 'number' } as ColumnDef<Row>,
];
const mk = (...names: string[]): GridRow<Row>[] => names.map((name, i) => ({ id: String(i), data: { name, qty: i }, kind: 'data' }));
const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const contents = (b: Uint8Array) => [...text(b).matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => m[1]).filter((s) => /\bTj\b|\bre\b/.test(s));
const boxes = (b: Uint8Array) => [...text(b).matchAll(/\/MediaBox \[0 0 (\d+) (\d+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
const tms = (stream: string) => [...stream.matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe('bidi and Arabic joining', () => {
  const A = (s: string) => [...s].map((c) => c.codePointAt(0)!);
  it('reverses a Hebrew run and keeps a Latin run in order', () => {
    expect(bidiVisual(A('אבג'))).toEqual(A('גבא'));
    expect(bidiVisual(A('abc'))).toEqual(A('abc'));
    // Latin inside a right-to-left paragraph stays in reading order, and the run moves to the left
    expect(bidiVisual(A('אב abc'), true)).toEqual(A('abc בא'));
  });
  it('keeps digits in order inside right-to-left text and mirrors brackets', () => {
    expect(bidiVisual(A('אב 12'))).toEqual(A('12 בא'));
    expect(bidiVisual(A('א(ב)'))).toEqual(A('(ב)א'));
    expect(bidiVisual(A('(א)'), true)).toEqual(A('(א)'));
  });
  it('joins Arabic letters into isolated, initial, medial and final forms', () => {
    expect(shapeArabic(A('ب'))).toEqual([0xfe8f]);
    expect(shapeArabic(A('بب'))).toEqual([0xfe91, 0xfe90]);
    expect(shapeArabic(A('ببب'))).toEqual([0xfe91, 0xfe92, 0xfe90]);
    // Alef joins only to the letter before it
    expect(shapeArabic(A('اب'))).toEqual([0xfe8d, 0xfe8f]);
    expect(shapeArabic(A('با'))).toEqual([0xfe91, 0xfe8e]);
  });
  it('writes the lam-alef ligature, and a marks does not break a join', () => {
    expect(shapeArabic(A('لا'))).toEqual([0xfefb]);
    expect(shapeArabic(A('بلا'))).toEqual([0xfe91, 0xfefc]);
    expect(shapeArabic(A('بَب'))).toEqual([0xfe91, 0x064e, 0xfe90]);
  });
  it('leaves other text alone and drops joiners', () => {
    expect(shapeArabic(A('abc'))).toEqual(A('abc'));
    expect(shapeArabic(A('ب‌ب'))).toEqual([0xfe8f, 0xfe8f]);
  });
});

describe('PDF layout options', () => {
  it('sets margins', () => {
    const [page] = contents(exportToPdfBytes(mk('a'), cols, { margins: { left: 100, top: 50 } }));
    expect(Math.min(...tms(page).map((p) => p[0]))).toBeGreaterThanOrEqual(100);
    const title = tms(page)[0];
    expect(title[1]).toBe(792 - 50 - 8);
  });
  it('picks the orientation', () => {
    expect(boxes(exportToPdfBytes(mk('a'), cols))[0]).toEqual([612, 792]);
    expect(boxes(exportToPdfBytes(mk('a'), cols, { orientation: 'landscape' }))[0]).toEqual([792, 612]);
    const wide = Array.from({ length: 8 }, (_, i) => ({ key: `c${i}`, title: `C${i}` }) as ColumnDef<Row>);
    expect(boxes(exportToPdfBytes(mk('a'), wide))[0]).toEqual([792, 612]);
    expect(boxes(exportToPdfBytes(mk('a'), wide, { orientation: 'portrait' }))[0]).toEqual([612, 792]);
  });
  it('gives a column a fixed width and shares the rest', () => {
    const [page] = contents(exportToPdfBytes(mk('a'), cols, { columnWidths: { name: 100 } }));
    // The second header starts after the first column: 36 margin + 100 width + padding
    const xs = tms(page).filter((p) => p[1] === 792 - 36 - 28 - 12).map((p) => p[0]);
    expect(xs[0]).toBe(39);
    expect(xs[1]).toBeGreaterThan(136);
  });
  it('wraps long text onto more lines when asked, and cuts it otherwise', () => {
    const long = 'word '.repeat(40).trim();
    const cut = contents(exportToPdfBytes(mk(long), cols, { columnWidths: { name: 80 } }))[0];
    const wrapped = contents(exportToPdfBytes(mk(long), cols, { columnWidths: { name: 80 }, wrapText: true }))[0];
    expect(cut).toContain('...');
    expect((wrapped.match(/Tj/g) ?? []).length).toBeGreaterThan((cut.match(/Tj/g) ?? []).length + 3);
    // maxLines ends the last line with an ellipsis
    const capped = contents(exportToPdfBytes(mk(long), cols, { columnWidths: { name: 80 }, wrapText: true, maxLines: 2 }))[0];
    expect(capped).toContain('...');
  });
  it('wraps a column that asks for it when the option is left out', () => {
    const c: ColumnDef<Row>[] = [{ key: 'name', title: 'Name', wrapText: true, width: 60 } as ColumnDef<Row>, cols[1]];
    const out = contents(exportToPdfBytes(mk('word '.repeat(30)), c))[0];
    expect((out.match(/Tj/g) ?? []).length).toBeGreaterThan(6);
  });
  it('moves a tall row to the next page and still ends', () => {
    const rows = mk(...Array.from({ length: 60 }, () => 'word '.repeat(60)));
    const out = exportToPdfBytes(rows, cols, { columnWidths: { name: 100 }, wrapText: true });
    expect(boxes(out).length).toBeGreaterThan(5);
  });
  it('sets the font size and centres text', () => {
    const c: ColumnDef<Row>[] = [{ key: 'name', title: 'Name', align: 'center' } as ColumnDef<Row>];
    const [page] = contents(exportToPdfBytes(mk('a'), c, { fontSize: 12 }));
    expect(page).toContain('/F1 12 Tf');
    const x = tms(page).find((p) => p[1] < 700 && p[1] > 600)!;
    expect(x[0]).toBeGreaterThan(200);
  });
});

describe('PDF headings, headers, footers and cover page', () => {
  it('writes a subtitle, header and footer with tokens', () => {
    const out = text(
      exportToPdfBytes(mk('a'), cols, {
        title: 'Sales',
        subtitle: 'Q1 report',
        header: { left: '{title}', right: '{date}' },
        footer: { left: 'Page {page}/{pages}', right: 'Secret' },
        date: new Date(2026, 0, 5),
      })
    );
    expect(out).toContain('(Q1 report)');
    expect(out).toContain('(2026-01-05)');
    expect(out).toContain('(Page 1/1)');
    expect(out).toContain('(Secret)');
    expect(out).not.toContain('(Page 1 of 1)');
  });
  it('keeps the page label when there is no footer option', () => {
    expect(text(exportToPdfBytes(mk('a'), cols))).toContain('(Page 1 of 1)');
    expect(text(exportToPdfBytes(mk('a'), cols, { footer: 'x {page}' }))).toContain('(x 1)');
  });
  it('adds a cover page that is not numbered', () => {
    const rows = mk(...Array.from({ length: 3 }, (_, i) => `r${i}`));
    const plain = exportToPdfBytes(rows, cols);
    const out = exportToPdfBytes(rows, cols, { coverPage: { title: 'Annual', subtitle: 'FY26', lines: ['Confidential'] } });
    expect(boxes(out).length).toBe(boxes(plain).length + 1);
    const t = text(out);
    expect(t).toContain('(Annual)');
    expect(t).toContain('(Confidential)');
    expect(t).toContain('(Page 1 of 1)');
    // The heading is on the cover, so the table page has no title block
    expect(t).not.toContain('/F2 14 Tf');
    expect(text(exportToPdfBytes(rows, cols, { coverPage: true }))).toContain('(Cobalt Grid Export)');
  });
});

describe('PDF colours, links, images and watermarks', () => {
  it('colours the header, stripes and cells', () => {
    const out = text(
      exportToPdfBytes(mk('a', 'b', 'c'), cols, {
        headerBackground: '#112233',
        headerColor: 'white',
        stripeColor: 'rgb(240, 240, 240)',
        gridLineColor: '#ccc',
        cellStyle: ({ value }) => (value === 'c' ? { color: 'red', background: '#ffff00', bold: true } : undefined),
      })
    );
    expect(out).toContain('0.067 0.133 0.2 rg');
    expect(out).toContain('1 1 1 rg');
    expect(out).toContain('0.941 0.941 0.941 rg');
    expect(out).toContain('1 0 0 rg');
    expect(out).toContain('1 1 0 rg');
    expect(out).toContain('0.8 0.8 0.8 RG');
    // Every colour is put back to black after the text
    expect(out).toContain('0 g 0 G');
  });
  it('reads the column cellStyle only when asked', () => {
    const c: ColumnDef<Row>[] = [{ key: 'name', title: 'Name', cellStyle: () => ({ color: '#ff0000', fontWeight: 'bold' }) } as ColumnDef<Row>];
    expect(text(exportToPdfBytes(mk('a'), c))).not.toContain('1 0 0 rg');
    expect(text(exportToPdfBytes(mk('a'), c, { styles: true }))).toContain('1 0 0 rg');
  });
  it('writes link annotations', () => {
    const rows = mk('https://example.com/a?b=é', 'plain', 'javascript:alert(1)');
    const out = text(exportToPdfBytes(rows, cols, { hyperlinks: true }));
    expect(out.match(/\/Subtype \/Link/g)).toHaveLength(1);
    expect(out).toContain('/URI (https://example.com/a?b=%C3%A9)');
    expect(out).toContain('/Annots [');
    const fn = text(exportToPdfBytes(rows, cols, { hyperlinks: ({ value }) => (value === 'plain' ? 'mailto:x@y.z' : null) }));
    expect(fn).toContain('/URI (mailto:x@y.z)');
    expect(text(exportToPdfBytes(rows, cols))).not.toContain('/Annots');
  });
  const pngBytes = (colour: number) => {
    const crc = () => Buffer.alloc(4);
    const chunk = (type: string, body: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(body.length);
      return Buffer.concat([len, Buffer.from(type), body, crc()]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = 8;
    ihdr[9] = colour;
    const channels = colour === 2 ? 3 : colour === 6 ? 4 : 1;
    const raw = Buffer.concat(Array.from({ length: 2 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(2 * channels, 200)])));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  };
  const url = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  it('draws a PNG without alpha as an image and leaves one with alpha as text', () => {
    const ok = text(exportToPdfBytes(mk(url(pngBytes(2))), cols, { images: true }));
    expect(ok).toContain('/Subtype /Image');
    expect(ok).toContain('/FlateDecode');
    expect(ok).toContain('/Predictor 15 /Colors 3');
    expect(ok).toContain('/Im1 Do');
    const alpha = text(exportToPdfBytes(mk(url(pngBytes(6))), cols, { images: true }));
    expect(alpha).not.toContain('/Subtype /Image');
    expect(text(exportToPdfBytes(mk(url(pngBytes(2))), cols))).not.toContain('/Subtype /Image');
  });
  it('draws a JPEG as it is', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 4, 0, 6, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9, 0, 0]);
    const out = text(exportToPdfBytes(mk(`data:image/jpeg;base64,${jpg.toString('base64')}`), cols, { images: true }));
    expect(out).toContain('/Width 6 /Height 4 /ColorSpace /DeviceRGB');
    expect(out).toContain('/DCTDecode');
  });
  it('writes a watermark with opacity on every page', () => {
    const out = text(exportToPdfBytes(mk(...Array.from({ length: 120 }, (_, i) => `r${i}`)), cols, { watermark: { text: 'DRAFT', opacity: 0.3 } }));
    expect(out).toContain('/ca 0.3 /CA 0.3');
    const pages = out.match(/\/Type \/Page /g)!.length;
    expect(pages).toBeGreaterThan(1);
    expect(out.match(/\/GS1 gs/g)).toHaveLength(pages);
    expect(out).toContain('(DRAFT)');
    expect(text(exportToPdfBytes(mk('a'), cols, { watermark: 'COPY' }))).toContain('/ca 0.18');
  });
});

describe('PDF right to left', () => {
  const HEB = 'אבג';
  const ARB = 'ببب';
  const sample = `${HEB}${ARB}Name Qty0123456789.?Page of abc`;
  const font = buildFont(sample + 'ﺑﺒﺐ');
  const gid = (c: string) => font.glyphOf(c).toString(16).padStart(4, '0');
  const hexes = (stream: string) => [...stream.matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => m[1]);
  const c1: ColumnDef<Row>[] = [{ key: 'name', title: 'Name' } as ColumnDef<Row>];

  it('draws Hebrew in visual order', () => {
    const [page] = contents(exportToPdfBytes(mk(HEB), c1, { font: font.bytes }));
    expect(hexes(page)).toContain(`${gid('ג')}${gid('ב')}${gid('א')}`);
  });
  it('joins Arabic letters from the font presentation forms', () => {
    const [page] = contents(exportToPdfBytes(mk(ARB), c1, { font: font.bytes }));
    // Visual order of initial, medial, final is final, medial, initial
    expect(hexes(page)).toContain(`${gid('ﺐ')}${gid('ﺒ')}${gid('ﺑ')}`);
  });
  it('shows the plain letters when the font has no joining forms', () => {
    const plain = buildFont(`${ARB}Name`);
    const [page] = contents(exportToPdfBytes(mk(ARB), c1, { font: plain.bytes }));
    const g = plain.glyphOf('ب').toString(16).padStart(4, '0');
    expect(hexes(page)).toContain(`${g}${g}${g}`);
  });
  it('maps a joined glyph back to the letter for copying', () => {
    const t = text(exportToPdfBytes(mk(ARB), c1, { font: font.bytes }));
    expect(t).toContain(`<${gid('ﺑ').toUpperCase()}> <0628>`);
  });
  it('lays out a right-to-left grid from the right and aligns text to the right', () => {
    const two: ColumnDef<Row>[] = [{ key: 'name', title: 'Name', width: 100 } as ColumnDef<Row>, { key: 'qty', title: 'Qty', width: 100 } as ColumnDef<Row>];
    const ltr = tms(contents(exportToPdfBytes(mk('a'), two))[0]).filter((p) => p[1] === 792 - 36 - 28 - 12);
    const rtl = tms(contents(exportToPdfBytes(mk('a'), two, { rtl: true }))[0]).filter((p) => p[1] === 792 - 36 - 28 - 12);
    // Left to right the first column is at the left. Right to left it is at the right.
    expect(ltr[0][0]).toBeLessThan(ltr[1][0]);
    expect(rtl[0][0]).toBeGreaterThan(rtl[1][0]);
    expect(rtl[0][0]).toBeGreaterThan(400);
    // The title and header text are flush with the right edge
    expect(rtl[0][0] + 20).toBeLessThanOrEqual(612 - 36);
  });
  it('cuts the end of a right-to-left cell and keeps the start', () => {
    const long = 'אבג'.repeat(30);
    const out = contents(exportToPdfBytes(mk(long), c1, { font: font.bytes, columnWidths: { name: 80 } }))[0];
    const shown = hexes(out).find((h) => h.includes(gid('א')) && h.length < long.length * 4)!;
    expect(shown).toBeTruthy();
    // Ellipsis dots sit at the left, where the end of the text is
    expect(shown.startsWith(gid('.').repeat(3))).toBe(true);
    expect(shown.endsWith(gid('א'))).toBe(true);
  });
});
