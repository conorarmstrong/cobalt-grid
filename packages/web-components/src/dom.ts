/** Small DOM helpers shared by the element's modules. No dependencies. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  attrs?: Record<string, string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (attrs) for (const k of Object.keys(attrs)) node.setAttribute(k, attrs[k]);
  return node;
}

export function button(className: string, label: string, onClick: (e: MouseEvent) => void, text?: string): HTMLButtonElement {
  const b = el('button', className, { type: 'button', 'aria-label': label, title: label });
  b.textContent = text ?? label;
  b.addEventListener('click', onClick);
  return b;
}

/** Makes `parent`'s children exactly `children`, in order, touching the DOM only where it differs. */
export function syncChildren(parent: Element, children: Element[]): void {
  for (let i = 0; i < children.length; i++) {
    const want = children[i];
    const have = parent.children[i];
    if (have !== want) parent.insertBefore(want, have ?? null);
  }
  while (parent.children.length > children.length) parent.lastElementChild?.remove();
}

export function setAttr(node: Element, name: string, value: string | number | boolean | null | undefined): void {
  if (value === null || value === undefined || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
    return;
  }
  const v = value === true ? 'true' : String(value);
  if (node.getAttribute(name) !== v) node.setAttribute(name, v);
}

export function setClass(node: Element, className: string): void {
  if (node.className !== className) node.className = className;
}

export function setStyle(node: HTMLElement, prop: 'width' | 'height' | 'top' | 'transform' | 'inset-inline-start' | 'padding-inline-start', value: string): void {
  if (node.style.getPropertyValue(prop) !== value) node.style.setProperty(prop, value);
}
