// A minimal valid TrueType font built in code, so no font file is needed in tests.


export const concat = (parts: Uint8Array[]) => {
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
export function buildFont(chars: string, opts: { format12?: boolean } = {}) {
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

