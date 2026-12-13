// Right-to-left text for the PDF writer: Arabic joining forms and the Unicode bidirectional order.
// No dependencies. This is a compact version of UAX #9 that covers one paragraph with no explicit
// embeddings or isolates, which is what a grid cell holds.

type Bc = 'L' | 'R' | 'AL' | 'EN' | 'ES' | 'ET' | 'AN' | 'CS' | 'NSM' | 'BN' | 'WS' | 'ON';

const NSM_RE = /\p{Mn}/u;
const LETTER_RE = /\p{L}/u;
// eslint-disable-next-line no-irregular-whitespace
const RTL_RE = /[֐-ࣿ‏‫‮⁧יִ-﷿ﹰ-﻿\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/** True when the text holds a character from a right-to-left script. */
export function hasRtl(text: string): boolean {
  return RTL_RE.test(text);
}

function bidiClass(cp: number): Bc {
  if (cp === 0x200e) return 'L';
  if (cp === 0x200f) return 'R';
  if (cp === 0x200c || cp === 0x200d || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) return 'BN';
  if (cp >= 0x30 && cp <= 0x39) return 'EN';
  if ((cp >= 0x6f0 && cp <= 0x6f9) || (cp >= 0x2070 && cp <= 0x2079 && cp !== 0x2071 && cp !== 0x2072 && cp !== 0x2073)) return 'EN';
  if ((cp >= 0x660 && cp <= 0x669) || cp === 0x66b || cp === 0x66c || (cp >= 0x600 && cp <= 0x605)) return 'AN';
  if (cp === 0x2b || cp === 0x2d || cp === 0x207a || cp === 0x207b || cp === 0x2212) return 'ES';
  if (cp === 0x2c || cp === 0x2e || cp === 0x2f || cp === 0x3a || cp === 0xa0 || cp === 0x60c || cp === 0x202f) return 'CS';
  if ((cp >= 0x23 && cp <= 0x25) || (cp >= 0xa2 && cp <= 0xa5) || cp === 0xb0 || cp === 0xb1 || cp === 0x66a || (cp >= 0x20a0 && cp <= 0x20cf) || cp === 0x2030 || cp === 0x2031) return 'ET';
  if (cp === 0x20 || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x2028 || cp === 0x1680 || cp === 0x205f || cp === 0x3000 || cp === 0x9 || cp === 0xa || cp === 0xd) return 'WS';
  const ch = String.fromCodePoint(cp);
  if (NSM_RE.test(ch)) return 'NSM';
  if (cp === 0x61c) return 'ON';
  if ((cp >= 0x590 && cp <= 0x5ff) || (cp >= 0x7c0 && cp <= 0x85f) || (cp >= 0xfb1d && cp <= 0xfb4f) || (cp >= 0x10800 && cp <= 0x10fff) || (cp >= 0x1e800 && cp <= 0x1efff)) {
    return LETTER_RE.test(ch) || cp >= 0x10800 ? 'R' : 'ON';
  }
  if ((cp >= 0x600 && cp <= 0x7bf) || (cp >= 0x860 && cp <= 0x8ff) || (cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff)) {
    return LETTER_RE.test(ch) ? 'AL' : 'ON';
  }
  return LETTER_RE.test(ch) ? 'L' : 'ON';
}

/** The first strong character decides: true when it is right to left. */
export function paragraphIsRtl(text: string): boolean {
  for (const ch of text) {
    const c = bidiClass(ch.codePointAt(0)!);
    if (c === 'R' || c === 'AL') return true;
    if (c === 'L') return false;
  }
  return false;
}

const MIRROR: Record<number, number> = {
  0x28: 0x29, 0x29: 0x28, 0x3c: 0x3e, 0x3e: 0x3c, 0x5b: 0x5d, 0x5d: 0x5b, 0x7b: 0x7d, 0x7d: 0x7b,
  0xab: 0xbb, 0xbb: 0xab, 0x2039: 0x203a, 0x203a: 0x2039,
};

/**
 * Levels from the resolved bidi classes of one paragraph. Follows rules W1 to W7, N1, N2, I1 and I2
 * of UAX #9 for a single run at the paragraph's own level.
 */
function resolveLevels(types: Bc[], base: 0 | 1): number[] {
  const n = types.length;
  const sos: Bc = base === 1 ? 'R' : 'L';
  const t = types.slice();
  // W1
  for (let i = 0; i < n; i++) if (t[i] === 'NSM') t[i] = i === 0 ? sos : t[i - 1] === 'BN' ? sos : t[i - 1];
  // W2 and W3
  let strong: Bc = sos;
  for (let i = 0; i < n; i++) {
    const c = t[i];
    if (c === 'L' || c === 'R' || c === 'AL') strong = c;
    else if (c === 'EN' && strong === 'AL') t[i] = 'AN';
  }
  for (let i = 0; i < n; i++) if (t[i] === 'AL') t[i] = 'R';
  // W4
  for (let i = 1; i < n - 1; i++) {
    if (t[i] === 'ES' && t[i - 1] === 'EN' && t[i + 1] === 'EN') t[i] = 'EN';
    else if (t[i] === 'CS' && (t[i - 1] === 'EN' || t[i - 1] === 'AN') && t[i + 1] === t[i - 1]) t[i] = t[i - 1];
  }
  // W5
  for (let i = 0; i < n; i++) {
    if (t[i] !== 'ET') continue;
    let j = i;
    while (j < n && t[j] === 'ET') j++;
    if ((i > 0 && t[i - 1] === 'EN') || (j < n && t[j] === 'EN')) for (let k = i; k < j; k++) t[k] = 'EN';
    i = j - 1;
  }
  // W6
  for (let i = 0; i < n; i++) if (t[i] === 'ES' || t[i] === 'ET' || t[i] === 'CS') t[i] = 'ON';
  // W7
  strong = sos;
  for (let i = 0; i < n; i++) {
    if (t[i] === 'L' || t[i] === 'R') strong = t[i];
    else if (t[i] === 'EN' && strong === 'L') t[i] = 'L';
  }
  // N1 and N2
  const dir = (c: Bc): 'L' | 'R' | null => (c === 'L' ? 'L' : c === 'R' || c === 'EN' || c === 'AN' ? 'R' : null);
  const embed: 'L' | 'R' = base === 1 ? 'R' : 'L';
  for (let i = 0; i < n; i++) {
    if (t[i] !== 'ON' && t[i] !== 'WS' && t[i] !== 'BN') continue;
    let j = i;
    while (j < n && (t[j] === 'ON' || t[j] === 'WS' || t[j] === 'BN')) j++;
    const before = i === 0 ? embed : dir(t[i - 1]);
    const after = j === n ? embed : dir(t[j]);
    const out = before !== null && before === after ? before : embed;
    for (let k = i; k < j; k++) t[k] = out;
    i = j - 1;
  }
  // I1 and I2
  return t.map((c) => {
    if (base === 0) return c === 'R' ? 1 : c === 'AN' || c === 'EN' ? 2 : 0;
    return c === 'L' || c === 'EN' || c === 'AN' ? 2 : 1;
  });
}

/**
 * Puts the code points of one line in the order they are drawn, left to right. Characters in a
 * right-to-left run are mirrored when they are brackets. `rtl` is the paragraph direction, and
 * the first strong character decides when it is left out.
 */
export function bidiVisual(cps: number[], rtl?: boolean): number[] {
  if (cps.length === 0) return cps;
  const base: 0 | 1 = (rtl ?? paragraphIsRtl(String.fromCodePoint(...cps))) ? 1 : 0;
  const levels = resolveLevels(cps.map(bidiClass), base);
  const order = cps.map((_, i) => i);
  const max = Math.max(...levels);
  const minOdd = Math.min(...levels.filter((l) => l % 2 === 1), 99);
  for (let lvl = max; lvl >= minOdd && lvl > 0; lvl--) {
    for (let i = 0; i < order.length; i++) {
      if (levels[order[i]] < lvl) continue;
      let j = i;
      while (j < order.length && levels[order[j]] >= lvl) j++;
      const part = order.slice(i, j).reverse();
      for (let k = 0; k < part.length; k++) order[i + k] = part[k];
      i = j - 1;
    }
  }
  return order.map((idx) => (levels[idx] % 2 === 1 ? (MIRROR[cps[idx]] ?? cps[idx]) : cps[idx]));
}

// ---- Arabic joining ----

// Letters that join to the letter before them only. Every other Arabic letter with presentation
// forms joins on both sides.
const RIGHT_JOINING = /[آ-إاةد-زوٱ-ٳٵ-ٷڈ-ڙۀۃ-ۋۍۏےۓە]/;
const LAM = 0x644;
const ALEFS = new Set([0x622, 0x623, 0x625, 0x627]);

interface Forms {
  isolated: number;
  final: number;
  initial: number;
  medial: number;
  dual: boolean;
}

let formsByBase: Map<number, Forms> | null = null;
let ligatures: Map<number, [number, number]> | null = null;

/**
 * The presentation forms of each Arabic letter, found from the compatibility decompositions that
 * the platform carries. In each group the forms run isolated, final, initial, medial.
 */
function loadForms(): void {
  if (formsByBase) return;
  const groups = new Map<number, number[]>();
  const ligs = new Map<number, [number, number]>();
  const scan = (from: number, to: number) => {
    for (let cp = from; cp <= to; cp++) {
      const d = String.fromCodePoint(cp).normalize('NFKC');
      const parts = [...d];
      if (parts.length === 1 && parts[0].codePointAt(0) !== cp) {
        const base = parts[0].codePointAt(0)!;
        if (base >= 0x621 && base <= 0x6d5) {
          const list = groups.get(base) ?? [];
          list.push(cp);
          groups.set(base, list);
        }
      } else if (parts.length === 2 && parts[0].codePointAt(0) === LAM && ALEFS.has(parts[1].codePointAt(0)!)) {
        const key = parts[1].codePointAt(0)!;
        const pair = ligs.get(key) ?? [0, 0];
        if (!pair[0]) pair[0] = cp;
        else pair[1] = cp;
        ligs.set(key, pair);
      }
    }
  };
  scan(0xfb50, 0xfdff);
  scan(0xfe70, 0xfefc);
  const map = new Map<number, Forms>();
  for (const [base, list] of groups) {
    if (list.length < 2) continue;
    const dual = !RIGHT_JOINING.test(String.fromCodePoint(base));
    map.set(base, {
      isolated: list[0],
      final: list[1],
      initial: dual && list[2] ? list[2] : list[0],
      medial: dual && list[3] ? list[3] : list[1],
      dual,
    });
  }
  formsByBase = map;
  ligatures = ligs;
}

const isArabicLetter = (cp: number) => (cp >= 0x621 && cp <= 0x64a) || (cp >= 0x671 && cp <= 0x6d5);
const isTransparent = (cp: number) => (cp >= 0x64b && cp <= 0x65f) || cp === 0x670 || (cp >= 0x6d6 && cp <= 0x6ed) || (cp >= 0x610 && cp <= 0x61a);

/** The code point before the first letter of an Arabic presentation form, so a font without the form can show the letter. */
export function presentationBase(cp: number): number[] | null {
  if (!((cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff))) return null;
  const d = [...String.fromCodePoint(cp).normalize('NFKC')].map((c) => c.codePointAt(0)!);
  return d.length === 1 && d[0] === cp ? null : d;
}

/**
 * Replaces Arabic letters with their joining forms: isolated, final, initial or medial, and the
 * lam-alef ligature. Text in logical order in and out. Other characters are untouched, except
 * that joiners (U+200C, U+200D) are removed after they have been used.
 */
export function shapeArabic(cps: number[]): number[] {
  loadForms();
  const forms = formsByBase!;
  const n = cps.length;
  const out: number[] = [];
  // Whether a character joins the letter after it: dual joining letters, tatweel and the joiner do
  const joinsNext = (cp: number) => cp === 0x640 || cp === 0x200d || (forms.get(cp)?.dual ?? false);
  // Whether a character accepts a join from the letter before it
  const joinsPrev = (cp: number) => cp === 0x640 || cp === 0x200d || forms.has(cp);
  const prevJoin = (i: number): boolean => {
    let j = i - 1;
    while (j >= 0 && isTransparent(cps[j])) j--;
    return j >= 0 && joinsNext(cps[j]);
  };
  const nextJoin = (i: number): boolean => {
    let j = i + 1;
    while (j < n && isTransparent(cps[j])) j++;
    return j < n && joinsPrev(cps[j]);
  };
  for (let i = 0; i < n; i++) {
    const cp = cps[i];
    if (cp === 0x200c || cp === 0x200d) continue;
    const f = isArabicLetter(cp) ? forms.get(cp) : undefined;
    if (!f) {
      out.push(cp);
      continue;
    }
    const prev = prevJoin(i);
    if (cp === LAM && i + 1 < n && ALEFS.has(cps[i + 1])) {
      const lig = ligatures!.get(cps[i + 1]);
      if (lig && lig[0]) {
        out.push(prev && lig[1] ? lig[1] : lig[0]);
        i++;
        continue;
      }
    }
    const next = f.dual && nextJoin(i);
    out.push(prev && next ? f.medial : prev ? f.final : next ? f.initial : f.isolated);
  }
  return out;
}
