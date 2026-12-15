/**
 * The serialiser of the DOM contract snapshots, shared by `dom-contract.test.tsx` and `dom-contract-cold.test.tsx`.
 * It reads the DOM only. It imports no component, so a test that resets the modules loads the grid on its own.
 */

// ---------- normalised serialiser ----------

const VOID = new Set(['input', 'br', 'img', 'hr']);

// The snapshots are what the grid draws. Every difference from the 1.x markup is in the list in `__snapshots__/dom-contract/ALLOWED.md`,
// the markup changes of 2.0.0. The centre is read in column order, because framework cells sit in a host after the plain ones.

// Set while `normaliseRoot` runs. The whole-root files read the state of a checkbox from its `checked` property, not its attribute.
// The attribute is the default value, which React sets when it makes the node and a recycled row node keeps, so a cold and a loaded
// mount can differ in it while the box looks the same.
let byProperty = false;

function attrsOf(el: Element): string {
  const checkbox = byProperty && el instanceof HTMLInputElement && el.type === 'checkbox';
  const listed = Array.from(el.attributes);
  if (checkbox && (el as HTMLInputElement).checked) listed.push(Object.assign(document.createAttribute('checked'), { value: '', synthetic: true }));
  return listed
    .filter((a) => a.name !== 'data-cg-cell' && !(checkbox && a.name === 'checked' && !(a as Attr & { synthetic?: boolean }).synthetic))
    .map((a): [string, string] => {
      let v = a.value.replace(/_r_[0-9a-z]+_|:r[0-9a-z]+:/g, 'GID');
      if (a.name === 'class') v = v.split(/\s+/).filter(Boolean).sort().join(' ');
      else if (a.name === 'style') v = v.split(';').map((s) => s.trim()).filter((x) => x).sort().join('; ');
      return [a.name, v];
    })
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${v.replace(/"/g, '&quot;')}"`))
    .join('');
}

function dump(node: Node, depth: number, out: string[]): void {
  const pad = '  '.repeat(depth);
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t) out.push(`${pad}${t}`);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const tag = el.localName;
  if (tag === 'svg') {
    out.push(`${pad}<svg${attrsOf(el)}>…</svg>`);
    return;
  }
  // The text of a live region is an announcement. It is set and cleared on a timer, so it is not part of the contract here.
  if (byProperty && el.hasAttribute('aria-live')) {
    out.push(`${pad}<${tag}${attrsOf(el)}></${tag}>`);
    return;
  }
  let kids: Node[] = Array.from(el.childNodes).filter((n) => n.nodeType === Node.ELEMENT_NODE || (n.textContent ?? '').trim() !== '');
  if (el.classList.contains('cg-center') && !el.closest('.cg-header')) {
    const flat = (n: Node): Node[] =>
      n instanceof Element && (n.classList.contains('cg-row-slots') || n.classList.contains('cg-row-slots-pinned')) ? Array.from(n.childNodes).flatMap(flat) : [n];
    const col = (n: Node) => Number((n as Element).getAttribute?.('aria-colindex') ?? 0);
    kids = kids.flatMap(flat).sort((a, b) => col(a) - col(b));
  }
  // The shared renderer draws into hosts that take no box of their own. Their children count as the parent's.
  if (el.hasAttribute('data-cg-header-host') || el.hasAttribute('data-cg-header-slot') || el.hasAttribute('data-cg-bottom-slot') || el.classList.contains('cg-slot-row') || el.classList.contains('cg-row-slots') || el.classList.contains('cg-row-slots-pinned')) {
    for (const k of kids) dump(k, depth, out);
    return;
  }
  if (VOID.has(tag) || kids.length === 0) {
    out.push(`${pad}<${tag}${attrsOf(el)}></${tag}>`);
    return;
  }
  out.push(`${pad}<${tag}${attrsOf(el)}>`);
  for (const k of kids) dump(k, depth + 1, out);
  out.push(`${pad}</${tag}>`);
}

/**
 * The opening tags of the ancestors up to the grid's root, then the viewport. The ancestors carry direction, zoom,
 * stripes and theme classes, so a fixture for those would otherwise look the same as a plain grid.
 */
export function normalise(el: Element, top: Element): string {
  const chain: Element[] = [];
  for (let p = el.parentElement; p && p !== top.parentElement; p = p.parentElement) chain.unshift(p);
  const out: string[] = chain.map((p, i) => `${'  '.repeat(i)}<${p.localName}${attrsOf(p)}>`);
  dump(el, chain.length, out);
  return out.join('\n') + '\n';
}


/** The whole grid root: toolbar, panels, pager, status bar and the viewport. */
export function normaliseRoot(root: Element): string {
  const out: string[] = [];
  byProperty = true;
  try {
    dump(root, 0, out);
  } finally {
    byProperty = false;
  }
  return out.join('\n') + '\n';
}
