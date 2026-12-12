// Streaming ZIP container writer. It knows nothing about XLSX. Callers hand it
// compressed bodies and the matching raw bytes, and it returns the bytes to emit.
// Every entry uses a data descriptor, so sizes are not needed up front.

const MAX_U32 = 0xffffffff;
const MAX_U16 = 0xffff;
const TWO32 = 0x100000000;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

/** Running CRC-32. Start from 0xffffffff and finish with `(state ^ 0xffffffff) >>> 0`. */
export function crc32Update(state: number, bytes: Uint8Array): number {
  let crc = state;
  for (let i = 0; i < bytes.length; i++) crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return crc;
}

function setU64(view: DataView, at: number, value: number): void {
  view.setUint32(at, value % TWO32, true);
  view.setUint32(at + 4, Math.floor(value / TWO32), true);
}

interface CentralEntry {
  nameBytes: Uint8Array;
  method: number;
  crc: number;
  comp: number;
  size: number;
  offset: number;
  /** The local header carried a ZIP64 extra field. */
  localZip64: boolean;
}

export interface ZipStreamOptions {
  /** Write ZIP64 structures even when every value fits in 32 bits. */
  zip64?: boolean;
  /** Value above which a size, offset or count needs ZIP64. Tests lower it. */
  limit?: number;
}

const DOS_DATE = 0x0021; // 1980-01-01
const FLAG_DESCRIPTOR_UTF8 = 0x0808;

export class ZipStreamWriter {
  private readonly encoder = new TextEncoder();
  private readonly forced: boolean;
  private readonly limit: number;
  private readonly central: CentralEntry[] = [];
  private offset = 0;
  private current: CentralEntry | null = null;
  private crcState = 0xffffffff;

  constructor(options: ZipStreamOptions = {}) {
    this.forced = options.zip64 ?? false;
    this.limit = options.limit ?? MAX_U32;
  }

  private count(bytes: Uint8Array): Uint8Array {
    this.offset += bytes.length;
    return bytes;
  }

  /**
   * Starts an entry. Returns its local header. `zip64` announces ZIP64 for this entry alone, which
   * lets it grow past 4 GiB. Without it, and without the writer option, such an entry throws.
   */
  begin(name: string, method: 0 | 8, zip64 = false): Uint8Array {
    if (this.current) throw new Error('ZIP entry already open');
    const wide = this.forced || zip64;
    const nameBytes = this.encoder.encode(name);
    const extraLen = wide ? 20 : 0;
    const header = new Uint8Array(30 + nameBytes.length + extraLen);
    const v = new DataView(header.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, wide ? 45 : 20, true);
    v.setUint16(6, FLAG_DESCRIPTOR_UTF8, true);
    v.setUint16(8, method, true);
    v.setUint16(12, DOS_DATE, true);
    if (wide) {
      v.setUint32(18, MAX_U32, true);
      v.setUint32(22, MAX_U32, true);
    }
    v.setUint16(26, nameBytes.length, true);
    v.setUint16(28, extraLen, true);
    header.set(nameBytes, 30);
    if (wide) {
      const at = 30 + nameBytes.length;
      v.setUint16(at, 0x0001, true);
      v.setUint16(at + 2, 16, true);
    }
    this.current = {
      nameBytes,
      method,
      crc: 0,
      comp: 0,
      size: 0,
      offset: this.offset,
      localZip64: wide,
    };
    this.crcState = 0xffffffff;
    return this.count(header);
  }

  /** Records a chunk. `raw` is the uncompressed data and `body` what goes into the archive. */
  track(raw: Uint8Array, body: Uint8Array): Uint8Array {
    const e = this.current;
    if (!e) throw new Error('No ZIP entry open');
    this.crcState = crc32Update(this.crcState, raw);
    e.size += raw.length;
    e.comp += body.length;
    // The local header is already written. Without a ZIP64 field in it, a 64-bit descriptor would be inconsistent.
    if (!e.localZip64 && (e.size > this.limit || e.comp > this.limit)) {
      throw new Error(`ZIP entry "${new TextDecoder().decode(e.nameBytes)}" is larger than 4 GiB. Set zip64: true to write it`);
    }
    return this.count(body);
  }

  /** Ends the entry. Returns its data descriptor. */
  end(): Uint8Array {
    const e = this.current;
    if (!e) throw new Error('No ZIP entry open');
    e.crc = (this.crcState ^ 0xffffffff) >>> 0;
    // The descriptor is 8 bytes wide only when the local header announced ZIP64.
    const wide = e.localZip64;
    const out = new Uint8Array(wide ? 24 : 16);
    const v = new DataView(out.buffer);
    v.setUint32(0, 0x08074b50, true);
    v.setUint32(4, e.crc, true);
    if (wide) {
      setU64(v, 8, e.comp);
      setU64(v, 16, e.size);
    } else {
      v.setUint32(8, e.comp, true);
      v.setUint32(12, e.size, true);
    }
    this.central.push(e);
    this.current = null;
    return this.count(out);
  }

  /** Returns the central directory and end records. */
  finish(): Uint8Array {
    if (this.current) throw new Error('ZIP entry still open');
    const cdOffset = this.offset;
    const parts: Uint8Array[] = [];
    let cdSize = 0;
    for (const e of this.central) {
      const big = this.forced || e.localZip64 || e.size > this.limit || e.comp > this.limit || e.offset > this.limit;
      const extraLen = big ? 28 : 0;
      const h = new Uint8Array(46 + e.nameBytes.length + extraLen);
      const v = new DataView(h.buffer);
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, big ? 45 : 20, true);
      v.setUint16(6, big ? 45 : 20, true);
      v.setUint16(8, FLAG_DESCRIPTOR_UTF8, true);
      v.setUint16(10, e.method, true);
      v.setUint16(14, DOS_DATE, true);
      v.setUint32(16, e.crc, true);
      v.setUint32(20, big ? MAX_U32 : e.comp, true);
      v.setUint32(24, big ? MAX_U32 : e.size, true);
      v.setUint16(28, e.nameBytes.length, true);
      v.setUint16(30, extraLen, true);
      v.setUint32(42, big ? MAX_U32 : e.offset, true);
      h.set(e.nameBytes, 46);
      if (big) {
        const at = 46 + e.nameBytes.length;
        v.setUint16(at, 0x0001, true);
        v.setUint16(at + 2, 24, true);
        setU64(v, at + 4, e.size);
        setU64(v, at + 12, e.comp);
        setU64(v, at + 20, e.offset);
      }
      parts.push(h);
      cdSize += h.length;
    }
    const n = this.central.length;
    const needZip64 =
      this.forced || n > Math.min(MAX_U16, this.limit) || cdSize > this.limit || cdOffset > this.limit;
    if (needZip64) {
      const rec = new Uint8Array(56 + 20);
      const v = new DataView(rec.buffer);
      v.setUint32(0, 0x06064b50, true);
      setU64(v, 4, 44);
      v.setUint16(12, 45, true);
      v.setUint16(14, 45, true);
      setU64(v, 24, n);
      setU64(v, 32, n);
      setU64(v, 40, cdSize);
      setU64(v, 48, cdOffset);
      v.setUint32(56, 0x07064b50, true);
      setU64(v, 64, cdOffset + cdSize);
      v.setUint32(72, 1, true);
      parts.push(rec);
    }
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, needZip64 ? MAX_U16 : n, true);
    ev.setUint16(10, needZip64 ? MAX_U16 : n, true);
    ev.setUint32(12, needZip64 ? MAX_U32 : cdSize, true);
    ev.setUint32(16, needZip64 ? MAX_U32 : cdOffset, true);
    parts.push(eocd);
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return this.count(out);
  }
}
