/** Small writers of the element's own body. Each touches the DOM only where the value differs. */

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
