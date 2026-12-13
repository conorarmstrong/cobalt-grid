import type { VNode } from './contracts/vnode.js';
import { attrValue, cssValue } from './model/css-value.js';

const VOID = new Set(['input', 'br', 'img', 'hr', 'col', 'wbr']);

export const escapeText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, '&quot;');

/** The opening tag: class, attributes, then style, in the order the DOM writer sets them */
export function open(tag: string, cls: string | undefined, attrs: Readonly<Record<string, string | number | boolean | null | undefined>> | undefined, style: Readonly<Record<string, string | number | null | undefined>> | undefined): string {
  let out = `<${tag}`;
  if (cls) out += ` class="${escapeAttr(cls)}"`;
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      if (k === 'indeterminate' && tag === 'input') continue;
      const v = attrValue(attrs[k]);
      if (v !== null) out += v === '' ? ` ${k}=""` : ` ${k}="${escapeAttr(v)}"`;
    }
  }
  if (style) {
    const decls: string[] = [];
    for (const k of Object.keys(style)) {
      const v = cssValue(k, style[k]);
      if (v !== null) decls.push(`${k}: ${v};`);
    }
    if (decls.length > 0) out += ` style="${escapeAttr(decls.join(' '))}"`;
  }
  return out + '>';
}

/** HTML for a node and its children. Text is escaped, so data never becomes markup. */
export function serializeVNode(v: VNode): string {
  if (v.tag === '#text') return escapeText(v.text ?? '');
  const head = open(v.tag, v.cls, v.attrs, v.style);
  if (VOID.has(v.tag)) return head;
  let inner = v.text !== undefined ? escapeText(v.text) : '';
  if (v.children) for (const c of v.children) inner += serializeVNode(c);
  return `${head}${inner}</${v.tag}>`;
}
