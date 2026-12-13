/** Small DOM writers. Each touches the DOM only where the value differs from what the caller last wrote. */

export function make<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, attrs?: Record<string, string>): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (attrs) for (const k of Object.keys(attrs)) node.setAttribute(k, attrs[k]);
  return node;
}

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
