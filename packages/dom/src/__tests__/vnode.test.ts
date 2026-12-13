import { describe, expect, it } from 'vitest';
import type { VNode } from '../contracts/vnode.js';
import { createVNode, patchVNode } from '../patch/vnode-patch.js';
import { serializeVNode } from '../serialize.js';
import { normalise } from '../testing/index.js';

const host = (nodes: VNode[]): HTMLElement => {
  const el = document.createElement('div');
  patchVNode(el, [], nodes);
  return el;
};

describe('the VNode writers', () => {
  it('draws the same markup in DOM and HTML', () => {
    const tree: VNode[] = [
      { tag: 'span', cls: 'a b', attrs: { 'data-cg-part': 'expand', 'aria-label': 'Toggle "x"', hidden: true, off: false, n: 3 }, style: { width: 10, opacity: 0.5, '--cg-d': 2, order: 1 }, text: 'a < b & c' },
      { tag: 'button', attrs: { type: 'button', tabindex: -1 }, children: [{ tag: 'svg', ns: 'svg', attrs: { viewBox: '0 0 16 16' }, children: [{ tag: 'path', ns: 'svg', attrs: { d: 'M0 0' } }] }] },
      { tag: 'input', cls: 'cg-checkbox', attrs: { type: 'checkbox', disabled: true } },
    ];
    expect(normalise(host(tree))).toBe(normalise(`<div>${tree.map(serializeVNode).join('')}</div>`));
  });

  it('never turns text into markup', () => {
    const el = host([{ tag: 'span', text: '<img src=x onerror=alert(1)>' }]);
    expect(el.querySelector('img')).toBeNull();
    expect(serializeVNode({ tag: 'span', text: '<b>' })).toBe('<span>&lt;b&gt;</span>');
  });

  it('writes only what differs and keeps the node', () => {
    const a: VNode = { tag: 'span', cls: 'x', attrs: { title: 'one' }, style: { width: 5 }, text: 'one' };
    const el = host([a]);
    const node = el.firstElementChild as HTMLElement;
    const text = node.firstChild;
    patchVNode(el, [a], [{ tag: 'span', cls: 'y', attrs: { id: 'k' }, style: { height: 6 }, text: 'two' }]);
    expect(el.firstElementChild).toBe(node);
    expect(node.firstChild).toBe(text);
    expect(node.className).toBe('y');
    expect(node.hasAttribute('title')).toBe(false);
    expect(node.id).toBe('k');
    expect(node.style.width).toBe('');
    expect(node.style.height).toBe('6px');
    expect(node.textContent).toBe('two');
  });

  it('matches siblings by key, so a mark that leaves does not move another', () => {
    const k = (key: string): VNode => ({ tag: 'span', key, cls: `m-${key}` });
    const el = host([k('1'), k('2'), k('3')]);
    const [n1, n2, n3] = Array.from(el.children);
    patchVNode(el, [k('1'), k('2'), k('3')], [k('3'), k('1'), k('4')]);
    const now = Array.from(el.children);
    expect(now[0]).toBe(n3);
    expect(now[1]).toBe(n1);
    expect(now[2].className).toBe('m-4');
    expect(n2.parentNode).toBeNull();
  });

  it('makes a node again when its tag changes, and removes what is gone', () => {
    const el = host([{ tag: 'span' }, { tag: 'b' }]);
    const first = el.children[0];
    patchVNode(el, [{ tag: 'span' }, { tag: 'b' }], [{ tag: 'div' }]);
    expect(el.children.length).toBe(1);
    expect(el.children[0]).not.toBe(first);
    expect(el.children[0].localName).toBe('div');
  });

  it('leaves the nodes before and after its range alone', () => {
    const el = document.createElement('div');
    el.innerHTML = '<i id="first"></i><i id="last"></i>';
    patchVNode(el, [], [{ tag: 'b', cls: 'one' }, { tag: 'b', cls: 'two' }], 1);
    expect(Array.from(el.children).map((c) => c.id || c.className)).toEqual(['first', 'one', 'two', 'last']);
    patchVNode(el, [{ tag: 'b', cls: 'one' }, { tag: 'b', cls: 'two' }], [{ tag: 'b', cls: 'one' }], 1);
    expect(Array.from(el.children).map((c) => c.id || c.className)).toEqual(['first', 'one', 'last']);
  });

  it('draws svg children in the svg namespace', () => {
    const el = createVNode(document, { tag: 'svg', ns: 'svg', children: [{ tag: 'path' }] });
    expect(el.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(el.firstElementChild!.namespaceURI).toBe('http://www.w3.org/2000/svg');
  });
});
