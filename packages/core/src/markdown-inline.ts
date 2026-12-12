/**
 * Inline Markdown for the `markdown` column type. It is parsed to a small tree and never to HTML:
 * a renderer builds elements from the tree, so text in a cell cannot add markup. No DOM.
 */

export type MarkdownNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'break' }
  | { type: 'strong' | 'em' | 'del'; children: MarkdownNode[] }
  | { type: 'link'; href: string; children: MarkdownNode[] };

/** Only these kinds of address can be followed from a link or an action. Anything else, such as `javascript:`, is dropped. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  // Browsers ignore control characters and spaces inside a scheme, so `java\tscript:` is `javascript:`
  const compact = href.replace(/[\u0000-\u0020]/g, '');
  if (/^(?:https?:|mailto:|tel:)/i.test(compact)) return href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) return undefined;
  return href.trim();
}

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
        const href = safeHref(m[2]);
        const children = parseInto(m[1], depth + 1);
        // A link to an unsafe address is its text alone
        if (href === undefined) out.push(...children);
        else out.push({ type: 'link', href, children });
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
 * breaks. Anything else, headings and HTML included, stays text. A link whose address `safeHref`
 * refuses, such as `javascript:`, is left as its text, so every `link.href` is safe to use.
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
