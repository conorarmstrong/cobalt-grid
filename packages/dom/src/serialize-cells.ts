import type { CellContent, CellModel, RowModel } from './contracts/model.js';
import type { VNode } from './contracts/vnode.js';
import { escapeText, open, serializeVNode } from './serialize.js';

// The cells and rows as HTML, and the nodes a cell holds. A static body only needs `serializeVNode`, which is in `serialize.ts`.

/** The nodes a cell holds between `before` and `after`: its content, or the content inside the wrap. Framework content draws nothing here. */
export function contentNodes(c: CellContent): VNode[] {
  switch (c.kind) {
    case 'text':
      return [{ tag: 'span', cls: 'cg-cell-text', text: c.text }];
    case 'nodes':
      return [...c.nodes];
    case 'skeleton':
      return [{ tag: 'span', cls: 'cg-skeleton' }];
    default:
      return [];
  }
}

/** Puts `inner` at the end of the children of the node `path` leads to, below `node` */
function inject(node: VNode, path: ReadonlyArray<number>, inner: VNode[]): VNode {
  if (path.length === 0) return { ...node, children: [...(node.children ?? []), ...inner] };
  const [i, ...rest] = path;
  const kids = [...(node.children ?? [])];
  kids[i] = inject(kids[i], rest, inner);
  return { ...node, children: kids };
}

/** Every node of a cell, in order, as one list. The content of the framework (slot, editor) is not in it. */
export function cellNodes(m: CellModel): VNode[] {
  const inner = contentNodes(m.content);
  const middle = m.wrap ? [inject(m.wrap.node, m.wrap.contentAt, inner)] : inner;
  return [...m.before, ...middle, ...m.after];
}

/** The attributes and style a cell has on its own element, as the writers set them */
export function cellProps(m: CellModel): { cls: string; attrs: Record<string, string | undefined>; style: Record<string, string | number | undefined> } {
  return { cls: m.cls.join(' '), attrs: { role: m.role, ...m.attrs }, style: m.style };
}

/** The content of a `dom` cell, as text. A node has no HTML here, so its markup comes from the node. */
function domContent(c: Extract<CellContent, { kind: 'dom' }>): string {
  const out = c.render();
  if (out === null) return '';
  if (typeof out === 'string') return escapeText(out);
  return out.nodeType === 1 ? (out as Element).outerHTML : escapeText(out.textContent ?? '');
}

/** HTML for one cell. This is what a server draws, and what the DOM writer's output is held to. */
export function serializeCell(m: CellModel): string {
  const p = cellProps(m);
  const head = open('div', p.cls, p.attrs, p.style);
  if (m.content.kind !== 'dom') return `${head}${cellNodes(m).map(serializeVNode).join('')}</div>`;
  // A `dom` cell holds the node its renderer made, inside the wrap when there is one
  const inner = domContent(m.content);
  if (!m.wrap) return `${head}${m.before.map(serializeVNode).join('')}${inner}${m.after.map(serializeVNode).join('')}</div>`;
  const marker = '\u0000';
  const wrapped = serializeVNode(inject(m.wrap.node, m.wrap.contentAt, [{ tag: 'i', text: marker }])).replace(`<i>${marker}</i>`, inner);
  return `${head}${m.before.map(serializeVNode).join('')}${wrapped}${m.after.map(serializeVNode).join('')}</div>`;
}

/** HTML for one row of cells. Rows with a body writer need the writer's `serialize` and are drawn by the caller. */
export function serializeRow(m: RowModel): string {
  const attrs: Record<string, string | undefined> = { role: 'row', 'aria-rowindex': String(m.ariaRowIndex), ...m.attrs };
  const center = m.cells.filter((c) => c.zone === 'center').map(serializeCell).join('');
  const left = m.cells.filter((c) => c.zone === 'left').map(serializeCell).join('');
  const right = m.cells.filter((c) => c.zone === 'right').map(serializeCell).join('');
  const lead = m.utility.filter((c) => c.zone === 'left').map(serializeCell).join('');
  const trail = m.utility.filter((c) => c.zone === 'right').map(serializeCell).join('');
  const centerTag = open('div', 'cg-center', undefined, { width: m.centerWidth });
  const head = (m.lead ?? []).map(serializeVNode).join('');
  if (m.bare) return `${open('div', m.cls.join(' '), attrs, m.style)}${head}</div>`;
  return `${open('div', m.cls.join(' '), attrs, m.style)}${head}${lead}${m.anchor ? serializeVNode(m.anchor) : ''}${left}${centerTag}${center}</div>${right}${trail}</div>`;
}
