// Pictures for the PDF writer. A JPEG goes in as it is, and a PNG without an alpha channel goes in
// as its own compressed data. Nothing is decoded. No dependencies.

/** A picture ready to be written as an image XObject. */
export interface PdfImage {
  width: number;
  height: number;
  /** The dictionary entries after the width and height, such as the colour space and filter. */
  entries: string;
  data: Uint8Array;
}

const MAX_BYTES = 4 * 1024 * 1024;
const URL_RE = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i;

function decode(text: string): Uint8Array | null {
  try {
    const bin = atob(text.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function jpeg(b: Uint8Array): PdfImage | null {
  let p = 2;
  let adobe = false;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    const marker = b[p + 1];
    if (marker === 0xff) {
      p++;
      continue;
    }
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xee && len >= 12 && String.fromCharCode(...b.subarray(p + 4, p + 9)) === 'Adobe') adobe = true;
    // Baseline and extended sequential frames, which every PDF reader can show
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (p + 10 > b.length) return null;
      const height = (b[p + 5] << 8) | b[p + 6];
      const width = (b[p + 7] << 8) | b[p + 8];
      const comps = b[p + 9];
      const space = comps === 1 ? '/DeviceGray' : comps === 3 ? '/DeviceRGB' : comps === 4 ? '/DeviceCMYK' : null;
      if (!space || !width || !height) return null;
      // Adobe CMYK files store inverted values
      const decodeArr = comps === 4 && adobe ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
      return { width, height, entries: `/ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode${decodeArr}`, data: b };
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    p += 2 + len;
  }
  return null;
}

function png(b: Uint8Array): PdfImage | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colour = -1;
  let interlace = 1;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (p + 12 <= b.length) {
    const len = v.getUint32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const body = b.subarray(p + 8, p + 8 + len);
    if (body.length < len) return null;
    if (type === 'IHDR' && len >= 13) {
      width = v.getUint32(p + 8);
      height = v.getUint32(p + 12);
      depth = b[p + 16];
      colour = b[p + 17];
      interlace = b[p + 20];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  // Alpha channels and interlacing need the pixels decoded, which is not done here
  if (!width || !height || interlace !== 0 || ![0, 2, 3].includes(colour) || idat.length === 0) return null;
  if (colour === 3 && !palette) return null;
  if (depth === 16 && colour === 3) return null;
  const colors = colour === 2 ? 3 : 1;
  let space = colour === 2 ? '/DeviceRGB' : '/DeviceGray';
  if (colour === 3) {
    const hex = Array.from(palette!, (x) => x.toString(16).padStart(2, '0')).join('');
    space = `[/Indexed /DeviceRGB ${Math.floor(palette!.length / 3) - 1} <${hex}>]`;
  }
  const total = idat.reduce((n, c) => n + c.length, 0);
  const data = new Uint8Array(total);
  let o = 0;
  for (const c of idat) {
    data.set(c, o);
    o += c.length;
  }
  return {
    width,
    height,
    entries: `/ColorSpace ${space} /BitsPerComponent ${depth} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${colors} /BitsPerComponent ${depth} /Columns ${width} >>`,
    data,
  };
}

/** The picture in a `data:image` PNG or JPEG URL, or `null` when it is something else or cannot be written. */
export function readPdfImage(url: string): PdfImage | null {
  if (url.length > MAX_BYTES * 1.4) return null;
  const m = URL_RE.exec(url);
  if (!m) return null;
  const b = decode(m[2]);
  if (!b || b.length < 12 || b.length > MAX_BYTES) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return png(b);
  return null;
}
