// What the readers of Excel files share: the ZIP reader, XML text helpers, date number formats and the
// shaping of a sheet. Not public. `io-engine.ts` reads `.xlsx` with it and `legacy-excel.ts` reads `.xls` and `.xlsb`.
import { shiftFormulaReferences } from './formula-ref-shift.js';
import { uniqueHeaders } from './text-io.js';
import { setOwn } from './text-writers.js';
import type { XlsxImportSheet } from './io-engine.js';

const DAY_MS = 86400000;

export interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  localOffset: number;
}

/**
 * The size limits of the readers: the largest single part they will inflate, whatever the archive declares, and the most
 * all the parts of one file may inflate to. Internal. Tests lower them to check a limit without building a huge file.
 */
export const xlsxLimits = { partBytes: 256 * 1024 * 1024, totalBytes: 512 * 1024 * 1024 };

/** Reads a ZIP64 64-bit field. Values past 2^53 cannot be offsets into a real buffer. */
function readU64(view: DataView, at: number): number {
  const hi = view.getUint32(at + 4, true);
  if (hi >= 0x200000) throw new Error('Invalid XLSX: ZIP64 value is too large');
  return hi * 0x100000000 + view.getUint32(at, true);
}

export function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid XLSX: ZIP end of central directory not found');
  let total = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (total === 0xffff || p === 0xffffffff || view.getUint32(eocd + 12, true) === 0xffffffff) {
    // ZIP64: the real values are in the record that the locator before the EOCD points at.
    const loc = eocd - 20;
    if (loc < 0 || view.getUint32(loc, true) !== 0x07064b50) {
      if (p === 0xffffffff) throw new Error('Invalid XLSX: ZIP64 locator not found');
    } else {
      const rec = readU64(view, loc + 8);
      if (rec + 56 > bytes.length || view.getUint32(rec, true) !== 0x06064b50) {
        throw new Error('Invalid XLSX: corrupt ZIP64 end of central directory');
      }
      total = readU64(view, rec + 32);
      p = readU64(view, rec + 48);
    }
  }
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < total; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) {
      throw new Error('Invalid XLSX: corrupt ZIP central directory');
    }
    const method = view.getUint16(p + 10, true);
    let compSize = view.getUint32(p + 20, true);
    let size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    let localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/^\/+/, '');
    if (size === 0xffffffff || compSize === 0xffffffff || localOffset === 0xffffffff) {
      // The ZIP64 extra field holds only the fields whose 32-bit value is 0xffffffff, in this order.
      const extraStart = p + 46 + nameLen;
      const extraEnd = Math.min(extraStart + extraLen, bytes.length);
      let q = extraStart;
      let found = false;
      while (q + 4 <= extraEnd) {
        const id = view.getUint16(q, true);
        const len = view.getUint16(q + 2, true);
        if (id === 0x0001) {
          let f = q + 4;
          const end = Math.min(q + 4 + len, extraEnd);
          const next = (): number => {
            if (f + 8 > end) throw new Error('Invalid XLSX: corrupt ZIP64 extra field');
            const v = readU64(view, f);
            f += 8;
            return v;
          };
          if (size === 0xffffffff) size = next();
          if (compSize === 0xffffffff) compSize = next();
          if (localOffset === 0xffffffff) localOffset = next();
          found = true;
          break;
        }
        q += 4 + len;
      }
      if (!found) throw new Error('Invalid XLSX: ZIP64 extra field is missing');
    }
    entries.set(name.toLowerCase(), { name, method, compSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available in this runtime');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(data as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new Error('Invalid XLSX: a part inflates past its declared size');
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Invalid XLSX')) throw e;
    throw new Error('Invalid XLSX: corrupt compressed data', { cause: e });
  }
  const out = new Uint8Array(size);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export async function readZipEntry(
  bytes: Uint8Array,
  entries: Map<string, ZipEntry>,
  name: string,
  budget?: { left: number }
): Promise<Uint8Array | null> {
  const entry = entries.get(name.toLowerCase());
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = entry.localOffset;
  if (o + 30 > bytes.length || view.getUint32(o, true) !== 0x04034b50) {
    throw new Error('Invalid XLSX: bad local header');
  }
  if (entry.size > xlsxLimits.partBytes) throw new Error('Invalid XLSX: a part is too large to read');
  if (budget) {
    budget.left -= entry.size;
    if (budget.left < 0) throw new Error('Invalid XLSX: the parts are too large to read');
  }
  const start = o + 30 + view.getUint16(o + 26, true) + view.getUint16(o + 28, true);
  const raw = bytes.subarray(start, start + entry.compSize);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateRaw(raw, entry.size);
  throw new Error(`Unsupported ZIP compression method ${entry.method}`);
}

export function decodeXmlText(s: string): string {
  return s
    .replace(/&(#x[0-9A-Fa-f]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, g: string) => {
      switch (g) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const code = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
          return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
      }
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

export function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) out[m[1]] = decodeXmlText(m[2] ?? m[3] ?? '');
  return out;
}

export function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '')
    .replace(/_./g, '')
    .replace(/\*./g, '');
  return /[dmyhs]/i.test(stripped);
}

export function isDateNumFmtId(id: number): boolean {
  return (
    (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)
  );
}

export function serialToIso(serial: number, date1904: boolean): string {
  if (serial >= 0 && serial < 1) {
    const secs = Math.round(serial * 86400);
    const h = Math.floor(secs / 3600) % 24;
    const mi = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return [h, mi, s].map((n) => String(n).padStart(2, '0')).join(':');
  }
  // Excel counts a 29 February 1900 that never was, so days before it sit one later
  const early = !date1904 && serial < 60 ? 1 : 0;
  const ms = Math.round((serial - 25569 + early + (date1904 ? 1462 : 0)) * DAY_MS);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  if (ms % DAY_MS === 0) return iso.slice(0, 10);
  return ms % 1000 === 0 ? iso.slice(0, 19) : iso.slice(0, 23);
}

export function resolveXlsxTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `xl/${target}`.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

export function shapeSheet(name: string, matrix: unknown[][], headerRow: boolean, frozen = { rows: 0, columns: 0 }): XlsxImportSheet {
  const frozenSplit = frozen.rows;
  const width = matrix.reduce((w, r) => Math.max(w, r.length), 0);
  const firstIdx = matrix.findIndex((r) => r.some((v) => v !== null));
  let headers: string[];
  let dataRows: unknown[][];
  if (headerRow && firstIdx >= 0) {
    headers = uniqueHeaders(
      matrix[firstIdx].map((v, i) => {
        const base = v === null || v === undefined ? '' : String(v).trim();
        return base || `col_${i}`;
      })
    );
    // Formulas in the file count the header rows. Shift them up so that, as in the
    // grid, row 1 is the first data row (the exact inverse of the export).
    const offset = firstIdx + 1;
    dataRows = matrix.slice(offset).map((r) =>
      r.map((v) =>
        typeof v === 'string' && v.length > 1 && v.startsWith('=')
          ? shiftFormulaReferences(v, -offset, 0, true)
          : v
      )
    );
  } else {
    headers = Array.from({ length: width }, (_, i) => `col_${i}`);
    dataRows = matrix;
  }
  const rows = dataRows
    .filter((r) => r.some((v) => v !== null))
    .map((r) => {
      const rec: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        setOwn(rec, h, r[i] ?? null);
      });
      return rec;
    });
  const headerRows = headerRow && firstIdx >= 0 ? firstIdx + 1 : 0;
  return { name, headers, rows, matrix, firstDataRow: headerRows, frozenRows: Math.max(0, frozenSplit - headerRows), frozenColumns: frozen.columns };
}
