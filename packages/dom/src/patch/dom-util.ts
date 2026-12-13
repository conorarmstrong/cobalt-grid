/** Small DOM writers. Each touches the DOM only where the value differs from what the caller last wrote. */

export { make } from './make.js';

/** Makes `parent`'s children exactly `children`, in order, touching the DOM only where it differs. */
export function syncChildren(parent: Element, children: ReadonlyArray<Node>): void {
  for (let i = 0; i < children.length; i++) {
    const want = children[i];
    const have = parent.childNodes[i];
    if (have !== want) parent.insertBefore(want, have ?? null);
  }
  while (parent.childNodes.length > children.length) parent.lastChild?.remove();
}

/** Writes attributes. `prev` holds what was written before and is updated. */
export function syncAttrs(el: Element, next: Record<string, string | null>, prev: Record<string, string | null>): void {
  for (const k of Object.keys(next)) {
    const v = next[k];
    if (prev[k] === v) continue;
    if (v === null) el.removeAttribute(k);
    else el.setAttribute(k, v);
    prev[k] = v;
  }
  for (const k of Object.keys(prev)) {
    if (!(k in next)) {
      if (prev[k] !== null) el.removeAttribute(k);
      delete prev[k];
    }
  }
}

/** Writes inline style declarations. `prev` holds what was written before and is updated. */
export function syncStyle(el: HTMLElement, next: Record<string, string>, prev: Record<string, string>): void {
  for (const k of Object.keys(next)) {
    if (prev[k] === next[k]) continue;
    el.style.setProperty(k, next[k]);
    prev[k] = next[k];
  }
  for (const k of Object.keys(prev)) {
    if (!(k in next)) {
      el.style.removeProperty(k);
      delete prev[k];
    }
  }
}

export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Makes `parent`'s children exactly `desired`, in order, moving as few as it can. A node that is moved is taken out of the document
 * and put back, which makes the browser paint more than the node: moving the rows of a window of a thousand cells each is the
 * dearest part of a fast scroll. So a node whose place is already right is left alone: the longest run of children that already
 * stands in the wanted order stays, and only the others are moved. Scrolling a window of rows is a rotation of the rows, which then
 * moves only the rows that came in.
 *
 * With `maxMoves`, a parent that would need more moves than that is left out of order and the function returns false. Nodes it did not
 * hold are added at the end, and nodes that are not wanted are taken out. The caller puts it in order later, when it is not busy.
 */
export function syncOrdered(parent: Element, desired: ReadonlyArray<Node>, maxMoves = Infinity): boolean {
  // An empty parent takes the nodes as they come. A parent that already holds them in order is left alone.
  if (parent.firstChild === null) {
    for (let i = 0; i < desired.length; i++) parent.appendChild(desired[i]);
    return true;
  }
  let same = parent.childNodes.length === desired.length;
  if (same) {
    let c: ChildNode | null = parent.firstChild;
    for (let i = 0; i < desired.length && same; i++, c = c?.nextSibling ?? null) same = c === desired[i];
    if (same) return true;
  }
  const at = new Map<Node, number>();
  for (let i = 0; i < desired.length; i++) at.set(desired[i], i);
  // What is there that is not wanted goes. What is there and wanted gives the sequence of wanted places, in the order it stands.
  const seq: number[] = [];
  const kept: Node[] = [];
  let child: ChildNode | null = parent.firstChild;
  while (child) {
    const next: ChildNode | null = child.nextSibling;
    const want = at.get(child);
    if (want === undefined) parent.removeChild(child);
    else {
      seq.push(want);
      kept.push(child);
    }
    child = next;
  }
  // The longest increasing run of `seq` stays where it is
  const n = seq.length;
  const tails: number[] = [];
  const prev: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (seq[tails[mid]] < seq[i]) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const stay = new Set<Node>();
  for (let k = tails.length > 0 ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) stay.add(kept[k]);
  if (n - stay.size > maxMoves) {
    for (const node of desired) if (!at.has(node) || node.parentNode !== parent) parent.appendChild(node);
    return false;
  }
  for (let i = desired.length - 1; i >= 0; i--) {
    const node = desired[i];
    if (stay.has(node)) continue;
    parent.insertBefore(node, desired[i + 1] ?? null);
  }
  return true;
}
