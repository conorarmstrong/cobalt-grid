// The DOM contract normaliser of the React suite (packages/react/src/__tests__/dom-contract.test.tsx), for the renderer's own tests.
// Attributes, class tokens and style declarations are sorted, svg interiors are collapsed and one node is written per line.

const VOID = new Set(['input', 'br', 'img', 'hr']);

function attrsOf(el: Element): string {
  return Array.from(el.attributes)
    .filter((a) => a.name !== 'data-cg-cell')
    .map((a): [string, string] => {
      let v = a.value.replace(/_r_[0-9a-z]+_/g, 'GID');
      if (a.name === 'class') v = v.split(/\s+/).filter(Boolean).sort().join(' ');
      else if (a.name === 'style') v = v.split(';').map((s) => s.trim().replace(/\s*:\s*/, ': ')).filter(Boolean).sort().join('; ');
      return [a.name, v];
    })
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${v.replace(/"/g, '&quot;')}"`))
    .join('');
}

function dump(node: Node, depth: number, out: string[]): void {
  const pad = '  '.repeat(depth);
  if (node.nodeType === 3) {
    const t = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t) out.push(`${pad}${t}`);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.localName;
  if (tag === 'svg') {
    out.push(`${pad}<svg${attrsOf(el)}>…</svg>`);
    return;
  }
  const kids = Array.from(el.childNodes).filter((n) => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent ?? '').trim() !== ''));
  // The framework's hosts take no box of their own. Their children count as the parent's.
  if (el.classList.contains('cg-row-slots') || el.classList.contains('cg-row-slots-pinned') || el.classList.contains('cg-slot-row')) {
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

/** HTML or an element, as one text that does not depend on the order attributes, classes or declarations were written in */
export function normalise(htmlOrEl: string | Element): string {
  let roots: Node[];
  if (typeof htmlOrEl === 'string') {
    const t = document.createElement('template');
    t.innerHTML = htmlOrEl;
    roots = Array.from(t.content.childNodes);
  } else roots = [htmlOrEl];
  const out: string[] = [];
  for (const r of roots) dump(r, 0, out);
  return out.join('\n') + '\n';
}
