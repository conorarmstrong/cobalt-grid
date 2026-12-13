import React from 'react';
import type { CellModel, VNode } from '@cobalt-grid/dom/internal';

// The React writer of the shared cell model. It draws the same element the DOM and HTML writers draw from a model: `div` with the
// model's class, attributes and style, then its `before` nodes, its content (inside the wrap when there is one) and its `after`
// nodes. The slot cells of the shared renderer and the static body draw through it. Not used by default paths yet.

const BOOLEAN_ATTRS = new Set(['disabled', 'hidden', 'readOnly', 'required', 'multiple', 'selected', 'open']);
const RENAMED: Record<string, string> = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', colspan: 'colSpan', rowspan: 'rowSpan', maxlength: 'maxLength', contenteditable: 'contentEditable', referrerpolicy: 'referrerPolicy' };

/** The same text a number or string style value has in the DOM and HTML writers */
const UNITLESS = new Set(['order', 'z-index', 'opacity', 'flex', 'flex-grow', 'flex-shrink', 'line-height', 'font-weight', 'zoom', 'grid-row', 'grid-column', 'column-count']);
const cssText = (name: string, v: string | number | null | undefined): string | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v === 'number') return UNITLESS.has(name) || name.startsWith('--') ? String(v) : `${v}px`;
  return v;
};

const camel = (s: string): string => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export function styleProps(style: Readonly<Record<string, string | number | null | undefined>> | undefined): React.CSSProperties | undefined {
  if (!style) return undefined;
  const out: Record<string, string> = {};
  for (const k of Object.keys(style)) {
    const v = cssText(k, style[k]);
    if (v !== undefined) out[k.startsWith('--') ? k : camel(k)] = v;
  }
  return out as React.CSSProperties;
}

export function attrProps(attrs: Readonly<Record<string, string | number | boolean | null | undefined>> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!attrs) return out;
  for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v === null || v === undefined || v === false) continue;
    // Property names, as React spells them: data and aria names stay, `tabindex` becomes `tabIndex`, `stroke-width` becomes `strokeWidth`
    const name = k.startsWith('data-') || k.startsWith('aria-') ? k : (RENAMED[k] ?? camel(k));
    if (name === 'indeterminate') continue;
    if (name === 'checked') out.defaultChecked = v === true;
    else out[name] = v === true ? (BOOLEAN_ATTRS.has(name) ? true : '') : v;
  }
  return out;
}

/** A `VNode` as React elements. Keys are the node's own, or its position. */
export function VNodeView({ node, svg, icon }: { node: VNode; svg?: boolean; icon?: React.ReactNode }): React.ReactElement {
  if (node.tag === '#text') return <>{node.text}</>;
  const inSvg = svg || node.ns === 'svg';
  const props: Record<string, unknown> = { ...attrProps(node.attrs) };
  if (node.cls) props.className = node.cls;
  const style = styleProps(node.style);
  if (style) props.style = style;
  const kids: React.ReactNode[] = [];
  if (node.text !== undefined) kids.push(node.text);
  if (node.children) node.children.forEach((c, i) => kids.push(<VNodeView key={c.key ?? i} node={c} svg={inSvg} icon={icon} />));
  // The mark the app draws goes in the expand button, which the model leaves empty for it
  else if (icon !== undefined && node.attrs?.['data-cg-part'] === 'expand') kids.push(icon);
  return React.createElement(node.tag, props, ...kids);
}

export function renderWrap(node: VNode, path: ReadonlyArray<number>, inner: React.ReactNode, key: number, icon?: React.ReactNode): React.ReactElement {
  if (path.length === 0) {
    const props: Record<string, unknown> = { key, ...attrProps(node.attrs) };
    if (node.cls) props.className = node.cls;
    const style = styleProps(node.style);
    if (style) props.style = style;
    const kids = (node.children ?? []).map((c, i) => <VNodeView key={c.key ?? i} node={c} svg={node.ns === 'svg'} icon={icon} />);
    return React.createElement(node.tag, props, ...kids, inner);
  }
  const [i, ...rest] = path;
  const props: Record<string, unknown> = { key, ...attrProps(node.attrs) };
  if (node.cls) props.className = node.cls;
  const style = styleProps(node.style);
  if (style) props.style = style;
  const kids = (node.children ?? []).map((c, j) => (j === i ? renderWrap(c, rest, inner, j, icon) : <VNodeView key={c.key ?? j} node={c} svg={node.ns === 'svg'} icon={icon} />));
  return React.createElement(node.tag, props, ...kids);
}

export interface CellShellProps {
  model: CellModel;
  /** The content a framework draws: the output of a user's renderer or editor. The shell draws every other kind of content itself. */
  children?: React.ReactNode;
  /** The mark the app draws in the expand button of the cell's wrap, in place of the default mark */
  icon?: React.ReactNode;
}

/** The nodes of a cell's own content, which the shell draws when the framework has none */
function contentOf(m: CellModel): React.ReactNode {
  const c = m.content;
  if (c.kind === 'text') return <span className="cg-cell-text">{c.text}</span>;
  if (c.kind === 'skeleton') return <span className="cg-skeleton" />;
  if (c.kind === 'nodes') return c.nodes.map((n, i) => <VNodeView key={n.key ?? i} node={n} />);
  return null;
}

export function CellShell({ model, children, icon }: CellShellProps): React.ReactElement {
  const own = model.content.kind === 'slot' || model.content.kind === 'editor' || model.content.kind === 'dom' ? children : contentOf(model);
  const inner = model.wrap ? renderWrap(model.wrap.node, model.wrap.contentAt, own, 0, icon) : own;
  const props: Record<string, unknown> = { role: model.role, className: model.cls.join(' '), ...attrProps(model.attrs as Record<string, string | undefined>) };
  const style = styleProps(model.style);
  if (style) props.style = style;
  return React.createElement(
    'div',
    props,
    model.before.map((n, i) => <VNodeView key={n.key ?? `b${i}`} node={n} />),
    inner,
    model.after.map((n, i) => <VNodeView key={n.key ?? `a${i}`} node={n} />)
  );
}
