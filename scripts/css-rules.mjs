// A small CSS rule-set parser and diff, with no dependencies. It reads a stylesheet into a flat list of rules, each
// keyed by its at-rule context and selector list, with whitespace and comments removed. Two sheets "contain the same
// rules" when their lists hold the same entries. `diffRules` also says whether the order of the entries changed.
//   node scripts/css-rules.mjs a.css b.css   print the difference, exit 1 when the rule sets differ
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const squash = (s) => s.replace(/\s+/g, ' ').replace(/\s*([{}:;,>+~])\s*/g, '$1').trim();

/** Removes comments, leaving strings alone. */
function stripComments(css) {
  let out = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      out += css.slice(i, j + 1);
      i = j;
    } else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 1;
    } else out += c;
  }
  return out;
}

/** Splits at top-level commas, outside brackets and strings. */
function splitTop(s, sep) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\') cur += s[++i] ?? '';
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else {
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      if (c === sep && depth === 0) {
        parts.push(cur);
        cur = '';
      } else cur += c;
    }
  }
  parts.push(cur);
  return parts;
}

/** `prop:value` with single spaces and no space around the colon. */
function decl(d) {
  const i = d.indexOf(':');
  if (i < 0) return squash(d);
  return `${d.slice(0, i).trim()}:${d.slice(i + 1).replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').trim()}`;
}

/** Index just past the `}` that closes the block opened at `open`. */
function closeOf(text, open) {
  let depth = 0;
  let quote = '';
  for (let j = open; j < text.length; j++) {
    const c = text[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j + 1;
  }
  return text.length;
}

/** Parses a list of rules. Nested style rules (CSS nesting) are not used in the sheet and are not read. */
function parseBlock(text, ctx, out) {
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    const end = closeOf(text, open);
    const inner = text.slice(open + 1, end - 1);
    i = end;
    if (!head.startsWith('@')) {
      const sels = splitTop(head, ',').map(squash).filter(Boolean);
      out.push({ key: [...ctx, sels.join(',')].join(' > '), body: splitTop(inner, ';').map((d) => d.trim()).filter(Boolean).map(decl).join(';') });
      continue;
    }
    const name = squash(head);
    if (/^@(-webkit-)?keyframes/.test(head)) {
      // A keyframes block is one rule, its frames kept in order
      const frames = [];
      parseBlock(inner, [], frames);
      out.push({ key: [...ctx, name].join(' > '), body: frames.map((f) => `${f.key}{${f.body}}`).join('') });
    } else if (/^@(media|supports|container|layer)\b/.test(head)) parseBlock(inner, [...ctx, name], out);
    else out.push({ key: [...ctx, name].join(' > '), body: squash(inner) });
  }
}

/** Every rule of a stylesheet as `{ key, body }`, in source order. */
export function parseRules(css) {
  const out = [];
  parseBlock(stripComments(css), [], out);
  return out;
}

const entry = (r) => `${r.key}{${r.body}}`;

/**
 * Compares two stylesheets. `missing` are entries only in `a`, `extra` only in `b`, counted as a multiset.
 * `reordered` is true when the entries are the same but in another order.
 */
export function diffRules(a, b) {
  const ra = parseRules(a).map(entry);
  const rb = parseRules(b).map(entry);
  const count = new Map();
  for (const e of ra) count.set(e, (count.get(e) ?? 0) + 1);
  const extra = [];
  for (const e of rb) {
    const n = count.get(e) ?? 0;
    if (n > 0) count.set(e, n - 1);
    else extra.push(e);
  }
  const missing = [];
  for (const [e, n] of count) for (let i = 0; i < n; i++) missing.push(e);
  const same = missing.length === 0 && extra.length === 0;
  return { missing, extra, same, reordered: same && ra.some((e, i) => e !== rb[i]), rules: ra.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [fa, fb] = process.argv.slice(2);
  const d = diffRules(readFileSync(fa, 'utf8'), readFileSync(fb, 'utf8'));
  console.log(`${d.rules} rules, ${d.missing.length} missing, ${d.extra.length} extra${d.reordered ? ', same rules in a different order' : ''}`);
  for (const m of d.missing.slice(0, 20)) console.log(`  - ${m.slice(0, 160)}`);
  for (const m of d.extra.slice(0, 20)) console.log(`  + ${m.slice(0, 160)}`);
  process.exit(d.same ? 0 : 1);
}
