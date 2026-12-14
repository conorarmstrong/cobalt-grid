// Makes HTML elements with their attributes and children in one call, for the parts that build panels.

type Attrs = Record<string, string | number | boolean | undefined>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('aria-') && v !== undefined) {
      e.setAttribute(k, String(v));
      continue;
    }
    if (v === undefined || v === false) continue;
    if (k === 'value' || k === 'checked' || k === 'disabled') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

/** A button of the grid's own look */
export function btn(label: string, onClick: () => void, attrs: Attrs = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'btn', ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
}

/** A select with its options. `choose` is called with the value picked. */
export function select(options: Array<[string, string]>, value: string, label: string, choose: (value: string) => void, cls = ''): HTMLSelectElement {
  const s = h('select', { 'aria-label': label, class: cls });
  for (const [v, text] of options) s.append(h('option', { value: v }, text));
  s.value = value;
  s.addEventListener('change', () => choose(s.value));
  return s;
}
