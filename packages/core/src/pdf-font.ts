// TrueType parsing, subsetting and PDF font objects for the PDF writer. No dependencies.

/** A parsed TrueType font with the tables the PDF writer needs. */
export interface ParsedTrueType {
  unitsPerEm: number;
  numGlyphs: number;
  /** Maps a code point to a glyph index; 0 when the font lacks the character. */
  glyphFor(cp: number): number;
  /** Advance width of a glyph in font units. */
  advance(gid: number): number;
  /** Builds a font file holding only the given glyphs. Glyph indexes are unchanged. */
  subset(gids: Iterable<number>): Uint8Array;
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
}

const u16 = (v: DataView, o: number) => v.getUint16(o);
const i16 = (v: DataView, o: number) => v.getInt16(o);
const u32 = (v: DataView, o: number) => v.getUint32(o);

function fail(msg: string): never {
  throw new Error(`exportToPdfBytes: invalid font: ${msg}`);
}

interface Table {
  offset: number;
  length: number;
}

function readCmap(v: DataView, cmap: Table): (cp: number) => number {
  const n = u16(v, cmap.offset + 2);
  let best: { off: number; rank: number } | null = null;
  for (let i = 0; i < n; i++) {
    const rec = cmap.offset + 4 + i * 8;
    const platform = u16(v, rec);
    const encoding = u16(v, rec + 2);
    const off = cmap.offset + u32(v, rec + 4);
    if (off + 4 > v.byteLength) continue;
    const format = u16(v, off);
    let rank = 0;
    if (format === 12 && ((platform === 3 && encoding === 10) || platform === 0)) rank = 5;
    else if (format === 4 && ((platform === 3 && encoding === 1) || platform === 0)) rank = 4;
    else if (format === 12 || format === 4) rank = 2;
    else if (format === 0 || format === 6) rank = 1;
    if (rank > 0 && (!best || rank > best.rank)) best = { off, rank };
  }
  if (!best) fail('no usable cmap subtable');
  const off = best.off;
  const format = u16(v, off);
  if (format === 0) return (cp) => (cp < 256 ? v.getUint8(off + 6 + cp) : 0);
  if (format === 6) {
    const first = u16(v, off + 6);
    const count = u16(v, off + 8);
    return (cp) => (cp >= first && cp < first + count ? u16(v, off + 10 + (cp - first) * 2) : 0);
  }
  if (format === 12) {
    const groups = u32(v, off + 12);
    return (cp) => {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = off + 16 + mid * 12;
        const start = u32(v, g);
        const end = u32(v, g + 4);
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return u32(v, g + 8) + (cp - start);
      }
      return 0;
    };
  }
  const segX2 = u16(v, off + 6);
  const seg = segX2 / 2;
  const endO = off + 14;
  const startO = endO + segX2 + 2;
  const deltaO = startO + segX2;
  const rangeO = deltaO + segX2;
  return (cp) => {
    if (cp > 0xffff) return 0;
    // End codes are sorted, so find the first segment whose end is at or past cp.
    let lo = 0;
    let hi = seg - 1;
    let i = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp > u16(v, endO + mid * 2)) lo = mid + 1;
      else {
        i = mid;
        hi = mid - 1;
      }
    }
    if (i < 0) return 0;
    if (cp < u16(v, startO + i * 2)) return 0;
    const delta = u16(v, deltaO + i * 2);
    const ro = u16(v, rangeO + i * 2);
    if (ro === 0) return (cp + delta) & 0xffff;
    const p = rangeO + i * 2 + ro + (cp - u16(v, startO + i * 2)) * 2;
    if (p + 2 > v.byteLength) return 0;
    const g = u16(v, p);
    return g === 0 ? 0 : (g + delta) & 0xffff;
  };
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    const w = ((bytes[i] << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0;
    sum = (sum + w) >>> 0;
  }
  return sum;
}

/** Parses a single TrueType (glyf outline) font. Throws a clear error for anything else. */
export function parseTrueType(data: Uint8Array): ParsedTrueType {
  if (!(data instanceof Uint8Array) || data.length < 12) fail('not a font file');
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = u32(v, 0);
  if (tag === 0x74746366) fail('font collections (.ttc) are not supported');
  if (tag === 0x4f54544f) fail('OpenType fonts with CFF outlines are not supported, use a TrueType (glyf) font');
  if (tag !== 0x00010000 && tag !== 0x74727565) fail('not a TrueType font');
  const count = u16(v, 4);
  const tables = new Map<string, Table>();
  for (let i = 0; i < count; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > data.length) fail('truncated table directory');
    const name = String.fromCharCode(data[rec], data[rec + 1], data[rec + 2], data[rec + 3]);
    const offset = u32(v, rec + 8);
    const length = u32(v, rec + 12);
    if (offset + length > data.length) fail(`table ${name} runs past the end of the file`);
    tables.set(name, { offset, length });
  }
  for (const req of ['head', 'hhea', 'maxp', 'hmtx', 'cmap', 'loca', 'glyf']) {
    if (!tables.has(req)) fail(`missing ${req} table`);
  }
  const head = tables.get('head')!;
  const hhea = tables.get('hhea')!;
  const maxp = tables.get('maxp')!;
  const hmtx = tables.get('hmtx')!;
  const loca = tables.get('loca')!;
  const glyf = tables.get('glyf')!;
  if (head.length < 54 || hhea.length < 36 || maxp.length < 6) fail('table too short');
  const unitsPerEm = u16(v, head.offset + 18);
  if (unitsPerEm === 0) fail('unitsPerEm is zero');
  const longLoca = i16(v, head.offset + 50) === 1;
  const numGlyphs = u16(v, maxp.offset + 4);
  const numHM = u16(v, hhea.offset + 34);
  if (numHM === 0 || numHM * 4 > hmtx.length) fail('bad hmtx table');
  if (loca.length < (numGlyphs + 1) * (longLoca ? 4 : 2)) fail('loca table too short');
  const glyphFor = readCmap(v, tables.get('cmap')!);

  const locaAt = (g: number) => (longLoca ? u32(v, loca.offset + g * 4) : u16(v, loca.offset + g * 2) * 2);
  const advance = (gid: number) => u16(v, hmtx.offset + Math.min(gid, numHM - 1) * 4);

  let italicAngle = 0;
  const post = tables.get('post');
  if (post && post.length >= 8) italicAngle = i16(v, post.offset + 4) + u16(v, post.offset + 6) / 65536;
  const ascent = i16(v, hhea.offset + 4);
  let capHeight = ascent;
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 90 && u16(v, os2.offset) >= 2) capHeight = i16(v, os2.offset + 88) || ascent;

  function subset(gids: Iterable<number>): Uint8Array {
    const keep = new Set<number>();
    const queue = [0, ...gids];
    while (queue.length) {
      const g = queue.pop()!;
      if (g >= numGlyphs || keep.has(g)) continue;
      keep.add(g);
      const start = locaAt(g);
      const end = locaAt(g + 1);
      if (end - start < 10 || glyf.offset + end > data.length) continue;
      let p = glyf.offset + start;
      if (i16(v, p) >= 0) continue;
      p += 10;
      for (;;) {
        const flags = u16(v, p);
        queue.push(u16(v, p + 2));
        p += 4 + (flags & 1 ? 4 : 2);
        if (flags & 0x8) p += 2;
        else if (flags & 0x40) p += 4;
        else if (flags & 0x80) p += 8;
        if (!(flags & 0x20)) break;
      }
    }
    let maxKept = 0;
    for (const g of keep) if (g > maxKept) maxKept = g;
    const newNum = maxKept + 1;
    const parts: Uint8Array[] = [];
    const newLoca = new DataView(new ArrayBuffer((newNum + 1) * 4));
    let pos = 0;
    for (let g = 0; g < newNum; g++) {
      newLoca.setUint32(g * 4, pos);
      if (!keep.has(g)) continue;
      const start = locaAt(g);
      const end = locaAt(g + 1);
      if (end <= start) continue;
      const slice = data.subarray(glyf.offset + start, glyf.offset + end);
      const padded = new Uint8Array((slice.length + 3) & ~3);
      padded.set(slice);
      parts.push(padded);
      pos += padded.length;
    }
    newLoca.setUint32(newNum * 4, pos);
    const newGlyf = new Uint8Array(pos);
    let o = 0;
    for (const part of parts) {
      newGlyf.set(part, o);
      o += part.length;
    }

    const newHM = Math.min(numHM, newNum);
    const newHmtx = new Uint8Array(newHM * 4 + (newNum - newHM) * 2);
    newHmtx.set(data.subarray(hmtx.offset, hmtx.offset + newHM * 4));
    if (newNum > newHM) {
      newHmtx.set(data.subarray(hmtx.offset + numHM * 4, hmtx.offset + numHM * 4 + (newNum - newHM) * 2), newHM * 4);
    }
    const newHead = data.slice(head.offset, head.offset + head.length);
    const hv = new DataView(newHead.buffer);
    hv.setUint32(8, 0);
    hv.setInt16(50, 1);
    const newHhea = data.slice(hhea.offset, hhea.offset + hhea.length);
    new DataView(newHhea.buffer).setUint16(34, newHM);
    const newMaxp = data.slice(maxp.offset, maxp.offset + maxp.length);
    new DataView(newMaxp.buffer).setUint16(4, newNum);

    const out: Array<[string, Uint8Array]> = [
      ['glyf', newGlyf],
      ['head', newHead],
      ['hhea', newHhea],
      ['hmtx', newHmtx],
      ['loca', new Uint8Array(newLoca.buffer)],
      ['maxp', newMaxp],
    ];
    for (const name of ['cvt ', 'fpgm', 'prep']) {
      const t = tables.get(name);
      if (t) out.push([name, data.slice(t.offset, t.offset + t.length)]);
    }
    out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const dirLen = 12 + out.length * 16;
    let total = dirLen;
    for (const [, b] of out) total += (b.length + 3) & ~3;
    const file = new Uint8Array(total);
    const fv = new DataView(file.buffer);
    fv.setUint32(0, 0x00010000);
    fv.setUint16(4, out.length);
    let pow = 1;
    let log = 0;
    while (pow * 2 <= out.length) {
      pow *= 2;
      log++;
    }
    fv.setUint16(6, pow * 16);
    fv.setUint16(8, log);
    fv.setUint16(10, out.length * 16 - pow * 16);
    let at = dirLen;
    let headAt = 0;
    out.forEach(([name, b], i) => {
      const rec = 12 + i * 16;
      for (let k = 0; k < 4; k++) file[rec + k] = name.charCodeAt(k);
      fv.setUint32(rec + 4, checksum(b));
      fv.setUint32(rec + 8, at);
      fv.setUint32(rec + 12, b.length);
      file.set(b, at);
      if (name === 'head') headAt = at;
      at += (b.length + 3) & ~3;
    });
    fv.setUint32(headAt + 8, (0xb1b0afba - checksum(file)) >>> 0);
    return file;
  }

  return {
    unitsPerEm,
    numGlyphs,
    glyphFor,
    advance,
    subset,
    bbox: [i16(v, head.offset + 36), i16(v, head.offset + 38), i16(v, head.offset + 40), i16(v, head.offset + 42)],
    ascent,
    descent: i16(v, hhea.offset + 6),
    capHeight,
    italicAngle,
  };
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

function utf16Hex(cp: number | string): string {
  if (typeof cp === 'string') return [...cp].map((c) => utf16Hex(c.codePointAt(0)!)).join('');
  if (cp <= 0xffff) return hex4(cp);
  const c = cp - 0x10000;
  return hex4(0xd800 + (c >> 10)) + hex4(0xdc00 + (c & 0x3ff));
}

/** A ToUnicode CMap for 2-byte glyph codes. */
export function buildToUnicode(map: Map<number, number | string>): string {
  const entries = [...map].sort((a, b) => a[0] - b[0]);
  let s =
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    s += `${chunk.length} beginbfchar\n`;
    for (const [gid, cp] of chunk) s += `<${hex4(gid)}> <${utf16Hex(cp)}>\n`;
    s += 'endbfchar\n';
  }
  return `${s}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}

/** Writes bytes as a string with one char per byte, so string length equals byte length. */
export function bytesToBinaryString(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}
