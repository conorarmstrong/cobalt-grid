/**
 * Every node the renderer draws inside a cell that is not plain text is a `VNode`. Three writers render it: `patchVNode`
 * (DOM), `serializeVNode` (HTML) and the React `VNodeView`. A test holds the three together.
 *
 * Rules:
 * - A `VNode` has no event handler fields. An interactive node carries `attrs['data-cg-part']` and, optionally,
 *   `attrs['data-cg-action']`, which the view's dispatcher routes.
 * - A `VNode` carries no raw HTML. Rich content builds nodes, so the CSP rules hold and the server render needs no extra step.
 * - A `VNode` tree is immutable once returned, so writers may compare by identity first.
 */
export interface VNode {
  /** Lowercase tag. Children of an svg set `ns`. `#text` is a text node, which holds `text` and nothing else. It is how text sits between elements. */
  tag: string;
  ns?: 'svg';
  /** Stable among siblings. Required when siblings can be added or removed, such as flash marks or tags. */
  key?: string | number;
  cls?: string;
  attrs?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  style?: Readonly<Record<string, string | number | null | undefined>>;
  text?: string;
  children?: ReadonlyArray<VNode>;
}
