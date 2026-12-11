import type { ColumnDef, SelectOption } from './types.js';

/**
 * Reading and showing the `tags`, `masked` and `markdown` column types. No DOM, so the grid and
 * the element draw from the same answers. Markdown is parsed to a small tree and never to HTML:
 * a renderer builds elements from it, so text in a cell cannot add markup.
 */

// ==================== TAGS ====================

/** The values a tags cell holds. An array is itself. Text is split at commas. Empty is none. */
export function tagValues(value: unknown): unknown[] {
  if (value === null || value === undefined || value === '') return [];
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined && v !== '');
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '');
  }
  return [value];
}

function optionOf(options: SelectOption[] | undefined, value: unknown): SelectOption | undefined {
  if (!options) return undefined;
  for (let i = 0; i < options.length; i++) if (options[i].value === value) return options[i];
  return undefined;
}

/** One tag to draw: its label, and the colour of its option. */
export interface TagItem {
  value: unknown;
  label: string;
  color?: string;
}

/** The tags of a cell, in order, with labels and colours from the column's `options`. */
export function tagItems<T>(value: unknown, col: Pick<ColumnDef<T>, 'options'>): TagItem[] {
  return tagValues(value).map((v) => {
    const opt = optionOf(col.options, v);
    return { value: v, label: opt?.label ?? String(v), color: opt?.color };
  });
}

/** The labels of a tags cell, joined by a comma and a space. For export, copy, search and editing. */
export function tagsText<T>(value: unknown, col: Pick<ColumnDef<T>, 'options'>): string {
  return tagItems(value, col)
    .map((t) => t.label)
    .join(', ');
}

/**
 * Text split at commas into the values of a tags cell. A part that names an option, by label or by
 * value, becomes that option's value. Other parts stay as text. Empty text gives an empty array.
 */
export function parseTagsText<T>(text: string, col: Pick<ColumnDef<T>, 'options'>): unknown[] {
  const out: unknown[] = [];
  for (const part of text.split(',')) {
    const s = part.trim();
    if (s === '') continue;
    const lower = s.toLowerCase();
    const hit = col.options?.find((o) => o.label.toLowerCase() === lower) ?? col.options?.find((o) => String(o.value).toLowerCase() === lower);
    out.push(hit ? hit.value : s);
  }
  return out;
}

// ==================== MASKED TEXT ====================

/** Longest run of mask characters drawn, so a long value does not show its length */
const MAX_MASK = 16;

/**
 * Text hidden behind a character. `keep` characters at the end stay readable, as in `••••1234`.
 * Empty stays empty. The length is the value's, up to 16.
 */
export function maskText(value: unknown, keep = 0, char = '•'): string {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  const chars = Array.from(text);
  const tail = Math.max(0, Math.min(Math.floor(keep) || 0, Math.floor(chars.length / 2)));
  const hidden = Math.min(chars.length - tail, MAX_MASK);
  const mark = Array.from(char)[0] ?? '•';
  return mark.repeat(hidden) + chars.slice(chars.length - tail).join('');
}

// ==================== MARKDOWN ====================

export type MarkdownNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'break' }
  | { type: 'strong' | 'em' | 'del'; children: MarkdownNode[] }
  | { type: 'link'; href: string; children: MarkdownNode[] };

/** Text past this is cut before it is read, so one huge cell cannot hold the page */
const MAX_MARKDOWN = 2000;
const MAX_DEPTH = 4;
const CACHE_LIMIT = 500;
const cache = new Map<string, MarkdownNode[]>();

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

function parseInto(src: string, depth: number): MarkdownNode[] {
  const out: MarkdownNode[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf });
    buf = '';
  };
  const pair = (i: number, mark: string, kind: 'strong' | 'em' | 'del'): number => {
    const end = src.indexOf(mark, i + mark.length);
    if (end <= i + mark.length) return -1;
    // The text between must not start or end with a space, so `2 * 3 * 4` is not italic
    const inner = src.slice(i + mark.length, end);
    if (/^\s|\s$/.test(inner) || depth >= MAX_DEPTH) return -1;
    flush();
    out.push({ type: kind, children: parseInto(inner, depth + 1) });
    return end + mark.length;
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length && /[\\`*_~[\]()!]/.test(src[i + 1])) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ type: 'break' });
      i++;
      continue;
    }
    if (c === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: 'code', text: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (c === '!' && src[i + 1] === '[') {
      // Images are not drawn. Their description is kept as text.
      const m = /^!\[([^\]]*)\]\(([^)\s]*)\)/.exec(src.slice(i));
      if (m) {
        buf += m[1];
        i += m[0].length;
        continue;
      }
    }
    if (c === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m && depth < MAX_DEPTH) {
        flush();
        out.push({ type: 'link', href: m[2], children: parseInto(m[1], depth + 1) });
        i += m[0].length;
        continue;
      }
    }
    let next = -1;
    if (c === '*' && src[i + 1] === '*') next = pair(i, '**', 'strong');
    else if (c === '_' && src[i + 1] === '_' && !isWordChar(src[i - 1])) next = pair(i, '__', 'strong');
    else if (c === '~' && src[i + 1] === '~') next = pair(i, '~~', 'del');
    else if (c === '*') next = pair(i, '*', 'em');
    else if (c === '_' && !isWordChar(src[i - 1])) next = pair(i, '_', 'em');
    if (next >= 0) {
      i = next;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

/**
 * The inline Markdown of a cell as a tree: bold, italic, struck-through, code, links and line
 * breaks. Anything else, headings and HTML included, stays text. A link keeps its address as
 * written. The renderer must check it before use.
 */
export function parseInlineMarkdown(source: unknown): MarkdownNode[] {
  if (source === null || source === undefined || source === '') return [];
  const text = String(source).slice(0, MAX_MARKDOWN);
  const hit = cache.get(text);
  if (hit) return hit;
  const nodes = parseInto(text, 0);
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(text, nodes);
  return nodes;
}

/** A tree as plain text, for search and export of the shown words alone. */
export function markdownPlainText(nodes: MarkdownNode[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text' || n.type === 'code') out += n.text;
    else if (n.type === 'break') out += ' ';
    else out += markdownPlainText(n.children);
  }
  return out;
}
