import type { VNode } from '../contracts/vnode.js';
import { attrValue, cssValue } from '../model/css-value.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Writes `attrs`, `cls` and `style` of a node in the order every writer uses: class, attributes, style. */
function writeProps(el: Element, prev: VNode | null, next: VNode): void {
  const cls = next.cls ?? '';
  if (!prev || (prev.cls ?? '') !== cls) {
    if (cls) el.setAttribute('class', cls);
    else el.removeAttribute('class');
  }
  const pa = prev?.attrs;
  const na = next.attrs;
  if (na) {
    for (const k of Object.keys(na)) {
      const v = attrValue(na[k]);
      // The state of a box is its property, which is written even when the model did not change: a click on the box may have moved it
      // and the grid has refused the change. The attribute only sets the first state, as React does, because a box the user has
      // pressed ignores it.
      if (k === 'checked' && el.localName === 'input') {
        if ((el as HTMLInputElement).checked !== (v !== null)) (el as HTMLInputElement).checked = v !== null;
        if (!prev && v !== null) el.setAttribute(k, v);
        continue;
      }
      // A box that is neither all nor none of its rows is a property too
      if (k === 'indeterminate' && el.localName === 'input') {
        if ((el as HTMLInputElement).indeterminate !== (v !== null)) (el as HTMLInputElement).indeterminate = v !== null;
        continue;
      }
      if (pa && attrValue(pa[k]) === v) continue;
      if (v === null) el.removeAttribute(k);
      else el.setAttribute(k, v);
    }
  }
  if (pa) {
    for (const k of Object.keys(pa)) {
      if (na && k in na) continue;
      if (k === 'checked' && el.localName === 'input') (el as HTMLInputElement).checked = false;
      else if (k === 'indeterminate' && el.localName === 'input') (el as HTMLInputElement).indeterminate = false;
      else el.removeAttribute(k);
    }
  }
  const ps = prev?.style;
  const ns = next.style;
  if (ns) {
    for (const k of Object.keys(ns)) {
      const v = cssValue(k, ns[k]);
      if (ps && cssValue(k, ps[k]) === v) continue;
      if (v === null) (el as HTMLElement).style.removeProperty(k);
      else (el as HTMLElement).style.setProperty(k, v);
    }
  }
  if (ps) for (const k of Object.keys(ps)) if (!ns || !(k in ns)) (el as HTMLElement).style.removeProperty(k);
}

/** Makes the node a `VNode` describes, with its children. */
export function createVNode(doc: Document, v: VNode): Element {
  // A node with the tag `#text` is bare text, which the cell of a row number is
  if (v.tag === '#text') return doc.createTextNode(v.text ?? '') as unknown as Element;
  const el = v.ns === 'svg' ? doc.createElementNS(SVG_NS, v.tag) : doc.createElement(v.tag);
  writeProps(el, null, v);
  if (v.text !== undefined) el.textContent = v.text;
  if (v.children) for (const c of v.children) el.appendChild(createVNode(doc, { ...c, ns: c.ns ?? v.ns }));
  return el;
}

/** Same tag and namespace, so the element can be kept and its props patched */
const same = (a: VNode, b: VNode): boolean => a.tag === b.tag && (a.ns ?? '') === (b.ns ?? '');

function patchOne(el: Element, prev: VNode, next: VNode): void {
  if (prev === next) return;
  if (next.tag === '#text') {
    if ((el as unknown as Text).data !== (next.text ?? '')) (el as unknown as Text).data = next.text ?? '';
    return;
  }
  writeProps(el, prev, next);
  if (next.text !== undefined || prev.text !== undefined) {
    if ((next.text ?? '') !== (prev.text ?? '') || el.textContent !== (next.text ?? '')) {
      // Text sits in one text node, so a change of the text changes its data and keeps the node
      const first = el.firstChild;
      if (next.text !== undefined && first && first.nodeType === 3 && el.childNodes.length === 1) (first as Text).data = next.text;
      else el.textContent = next.text ?? '';
    }
  }
  if (next.children || prev.children) patchVNode(el, prev.children ?? [], (next.children ?? []).map((c) => ({ ...c, ns: c.ns ?? next.ns })), 0);
}

/**
 * Makes the children of `parent` that were made from `prev` match `next`. Only the nodes of `prev` are touched, so the parent may
 * hold other nodes before them (`start` says how many) and after them. Nodes are matched by `key` when a node has one, and by
 * position among the nodes without one. A node whose tag changed is made again.
 */
export function patchVNode(parent: Node, prev: ReadonlyArray<VNode>, next: ReadonlyArray<VNode>, start = 0): void {
  const old: Node[] = prev.map((_, i) => parent.childNodes[start + i]);
  const placed = patchNodes(parent.ownerDocument ?? (parent as Document), old, prev, next);
  placed.forEach((n, i) => {
    const at = parent.childNodes[start + i] ?? null;
    if (at !== n) parent.insertBefore(n, at);
  });
}

/**
 * The matching of `patchVNode` without a parent: `old` are the nodes made from `prev`. Returns the nodes for `next`, reusing the old
 * ones that match and making the others. Old nodes that are not reused are taken out of their parent. The caller puts the result in place.
 */
export function patchNodes(doc: Document, old: ReadonlyArray<Node>, prev: ReadonlyArray<VNode>, next: ReadonlyArray<VNode>): Node[] {
  const byKey = new Map<string | number, number>();
  prev.forEach((v, i) => {
    if (v.key !== undefined) byKey.set(v.key, i);
  });
  const used = new Set<number>();
  const placed: Node[] = [];
  let loose = 0;
  next.forEach((v) => {
    let j = -1;
    if (v.key !== undefined) j = byKey.get(v.key) ?? -1;
    else {
      while (loose < prev.length && (prev[loose].key !== undefined || used.has(loose))) loose++;
      if (loose < prev.length) j = loose++;
    }
    if (j >= 0 && !used.has(j) && same(prev[j], v)) {
      used.add(j);
      patchOne(old[j] as Element, prev[j], v);
      placed.push(old[j]);
    } else placed.push(createVNode(doc, v));
  });
  old.forEach((n, j) => {
    if (!used.has(j) && n) n.parentNode?.removeChild(n);
  });
  return placed;
}
