import type { CellModel } from '../contracts/model.js';
import type { VNode } from '../contracts/vnode.js';
import { cssValue } from '../model/css-value.js';
import { contentNodes } from '../serialize-cells.js';
import { make, syncAttrs, syncStyle } from './dom-util.js';
import { patchVNode } from './vnode-patch.js';

/** What the writer remembers of one cell element, to write only what changed */
export interface CellRec {
  readonly el: HTMLElement;
  /** The model last written. Null before the first write. */
  model: CellModel | null;
  cls: string;
  attrs: Record<string, string | null>;
  style: Record<string, string>;
  before: VNode[];
  /** The content as nodes, or the wrap with the content in it */
  mid: VNode[];
  after: VNode[];
  /** The nodes a `dom` cell's renderer made. Framework content (slot, editor) is not tracked, because the framework owns it. */
  region: Node[];
  /** The bind of the fast path that last used this cell */
  gen: number;
}

export function createCellRec(doc: Document): CellRec {
  return { el: make(doc, 'div'), model: null, cls: '', attrs: {}, style: {}, before: [], mid: [], after: [], region: [], gen: 0 };
}

/** The node `path` leads to under `node`, as child indices */
function descend(el: Node, path: ReadonlyArray<number>): Node {
  let at = el;
  for (const i of path) at = at.childNodes[i];
  return at;
}

function vnodeAt(node: VNode, path: ReadonlyArray<number>): VNode {
  let at = node;
  for (const i of path) at = at.children![i];
  return at;
}

function withContent(node: VNode, path: ReadonlyArray<number>, inner: VNode[]): VNode {
  if (path.length === 0) return { ...node, children: [...(node.children ?? []), ...inner] };
  const [i, ...rest] = path;
  const kids = [...(node.children ?? [])];
  kids[i] = withContent(kids[i], rest, inner);
  return { ...node, children: kids };
}

/**
 * Writes a cell model into its element. A model with the key of the last one writes nothing. Otherwise it changes the class
 * string, the attributes that differ, the style declarations that differ and the nodes that differ, and no more. The element's
 * children are, in order, `before`, the content (inside the wrap when there is one) and `after`. Content the framework draws is
 * left alone, and `before` and `after` are found from the two ends of the element.
 */
export function patchCell(rec: CellRec, m: CellModel): void {
  const { el } = rec;
  if (rec.model && rec.model.key === m.key) {
    rec.model = m;
    return;
  }
  const cls = m.cls.join(' ');
  if (rec.cls !== cls) {
    el.className = cls;
    rec.cls = cls;
  }
  const attrs: Record<string, string | null> = { role: m.role };
  for (const k of Object.keys(m.attrs)) attrs[k] = m.attrs[k] ?? null;
  syncAttrs(el, attrs, rec.attrs);
  const style: Record<string, string> = {};
  for (const k of Object.keys(m.style)) {
    const v = cssValue(k, m.style[k]);
    if (v !== null) style[k] = v;
  }
  syncStyle(el, style, rec.style);

  // The content as nodes. Content a renderer or the framework draws is a region, which the wrap, when there is one, holds.
  const c = m.content;
  const inner = contentNodes(c);
  const mid: VNode[] = m.wrap ? [withContent(m.wrap.node, m.wrap.contentAt, inner)] : inner;
  patchVNode(el, rec.after, m.after, el.childNodes.length - rec.after.length);
  patchVNode(el, rec.mid, mid, rec.before.length);
  patchVNode(el, rec.before, m.before, 0);

  if (c.kind === 'dom' || rec.region.length > 0) {
    for (const n of rec.region) n.parentNode?.removeChild(n);
    rec.region = [];
    if (c.kind === 'dom') {
      const out = c.render();
      const nodes = out === null ? [] : [typeof out === 'string' ? el.ownerDocument.createTextNode(out) : out];
      const host = m.wrap ? (descend(el, [m.before.length, ...m.wrap.contentAt]) as Element) : el;
      const own = m.wrap ? (vnodeAt(m.wrap.node, m.wrap.contentAt).children?.length ?? 0) : m.before.length;
      const ref = host.childNodes[own] ?? null;
      for (const n of nodes) host.insertBefore(n, ref);
      rec.region = nodes;
    }
  }
  rec.before = m.before;
  rec.mid = mid;
  rec.after = m.after;
  rec.model = m;
}

/** Makes the element of a model, written once. */
export function writeCell(doc: Document, m: CellModel): HTMLElement {
  const rec = createCellRec(doc);
  patchCell(rec, m);
  return rec.el;
}

