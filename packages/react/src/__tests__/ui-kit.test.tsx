import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Dialog, GridTheme, Menu, Tree, type MenuEntry, type TreeNode } from '../ui.js';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number }).requestAnimationFrame = (cb) => (cb(), 0);
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  live.push({ root, container });
  return container;
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

describe('Dialog', () => {
  function Host({ onClose }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button id="opener" onClick={() => setOpen(true)}>
          open
        </button>
        <Dialog
          open={open}
          title="Rename"
          theme="paper"
          footer={<button id="ok">OK</button>}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        >
          <input id="name" />
        </Dialog>
      </>
    );
  }

  it('is not in the page while closed, and names itself by its title', () => {
    const c = mount(<Host />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    (c.querySelector('#opener') as HTMLElement).focus();
    click(c.querySelector('#opener') as HTMLElement);
    const dlg = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dlg.getAttribute('aria-labelledby') as string)?.textContent).toBe('Rename');
    // dressed in the theme
    expect(document.querySelector('.cg-portal')?.className).toContain('cg-theme-paper');
  });

  it('takes focus, keeps Tab inside, closes on Escape and gives focus back', () => {
    const onClose = vi.fn();
    const c = mount(<Host onClose={onClose} />);
    (c.querySelector('#opener') as HTMLElement).focus();
    click(c.querySelector('#opener') as HTMLElement);
    expect(document.activeElement?.id).toBe('name');
    (document.getElementById('ok') as HTMLElement).focus();
    key(document.activeElement as Element, 'Tab');
    expect(document.activeElement?.id).toBe('name');
    key(document.activeElement as Element, 'Tab', { shiftKey: true });
    expect(document.activeElement?.id).toBe('ok');
    key(document.activeElement as Element, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe('opener');
  });

  it('closes on a press on the backdrop unless told not to', () => {
    const onClose = vi.fn();
    mount(
      <>
        <Dialog open title="A" onClose={onClose} />
        <Dialog open title="B" onClose={onClose} disableBackdropClose />
      </>
    );
    const [first, second] = Array.from(document.querySelectorAll('.cg-dialog-backdrop'));
    act(() => void first.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => void second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Tree', () => {
  const nodes: TreeNode[] = [
    { id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1' }, { id: 'a2', label: 'A2' }] },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C', disabled: true },
  ];
  const items = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[role="treeitem"]'));
  const ids = (c: HTMLElement) => items(c).map((i) => i.dataset.nodeId);

  it('draws open nodes only and has the ARIA tree attributes', () => {
    const c = mount(<Tree nodes={nodes} label="Files" />);
    expect(c.querySelector('[role="tree"]')?.getAttribute('aria-label')).toBe('Files');
    expect(ids(c)).toEqual(['a', 'b', 'c']);
    expect(items(c)[0].getAttribute('aria-expanded')).toBe('false');
    expect(items(c)[1].hasAttribute('aria-expanded')).toBe(false);
    expect(items(c)[0].getAttribute('aria-setsize')).toBe('3');
  });

  it('opens with a click on the arrow and chooses with a click on the label', () => {
    const onSelect = vi.fn();
    const c = mount(<Tree nodes={nodes} defaultExpanded={[]} onSelect={onSelect} />);
    click(c.querySelector('.cg-uitree-toggle') as HTMLElement);
    expect(ids(c)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    expect(items(c)[1].getAttribute('aria-level')).toBe('2');
    click(items(c)[1]);
    expect(onSelect).toHaveBeenCalledWith('a1', expect.objectContaining({ id: 'a1' }));
    expect(items(c)[1].getAttribute('aria-selected')).toBe('true');
    click(items(c)[4]);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('moves and opens with the keyboard', () => {
    const onExpandedChange = vi.fn();
    const c = mount(<Tree nodes={nodes} onExpandedChange={onExpandedChange} />);
    items(c)[0].focus();
    key(items(c)[0], 'ArrowRight');
    expect(onExpandedChange).toHaveBeenLastCalledWith(['a']);
    expect(ids(c)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    key(items(c)[0], 'ArrowRight');
    expect(document.activeElement).toBe(items(c)[1]);
    key(items(c)[1], 'ArrowDown');
    expect(document.activeElement).toBe(items(c)[2]);
    key(items(c)[2], 'ArrowLeft');
    expect(document.activeElement).toBe(items(c)[0]);
    key(items(c)[0], 'ArrowLeft');
    expect(ids(c)).toEqual(['a', 'b', 'c']);
    key(items(c)[0], 'End');
    expect(document.activeElement?.getAttribute('data-node-id')).toBe('c');
    key(items(c)[2], 'Enter');
    expect(items(c)[2].getAttribute('aria-selected')).toBe('false');
    key(items(c)[2], 'ArrowUp');
    key(items(c)[1], 'Enter');
    expect(items(c)[1].getAttribute('aria-selected')).toBe('true');
  });

  it('follows controlled props', () => {
    const c = mount(<Tree nodes={nodes} expanded={['a']} selected="a2" onExpandedChange={() => {}} onSelect={() => {}} />);
    expect(ids(c)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    expect(items(c)[2].getAttribute('aria-selected')).toBe('true');
    click(items(c)[3]);
    expect(items(c)[2].getAttribute('aria-selected')).toBe('true');
  });

  it('applies a value alone on mount and on change, and lets the user change it between', () => {
    const c = document.createElement('div');
    document.body.appendChild(c);
    const root = createRoot(c);
    live.push({ root, container: c });
    const draw = (expanded: string[], selected: string) => act(() => root.render(<Tree nodes={nodes} expanded={expanded} selected={selected} />));
    draw(['a'], 'a1');
    expect(ids(c)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    click(items(c)[3]);
    expect(items(c)[3].getAttribute('aria-selected')).toBe('true');
    click(items(c)[0].querySelector('.cg-uitree-toggle') as HTMLElement);
    expect(ids(c)).toEqual(['a', 'b', 'c']);
    draw(['a', 'b'], 'a2');
    expect(ids(c)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    expect(items(c)[2].getAttribute('aria-selected')).toBe('true');
    draw(['a', 'b'], 'a2');
    click(items(c)[3]);
    expect(items(c)[3].getAttribute('aria-selected')).toBe('true');
  });
});

describe('Menu', () => {
  it('draws entries inside a theme and runs the chosen one', () => {
    const onSelect = vi.fn();
    const onDone = vi.fn();
    const entries: MenuEntry[] = [{ label: 'One', onSelect }, { kind: 'separator' }, { label: 'Two', disabled: true }];
    const c = mount(
      <GridTheme theme="obsidian">
        <Menu items={entries} onDone={onDone} />
      </GridTheme>
    );
    expect(c.querySelector('.cg-vars')?.className).toContain('cg-theme-obsidian');
    const buttons = Array.from(c.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(buttons.map((b) => b.textContent)).toEqual(['One', 'Two']);
    expect(buttons[1].disabled).toBe(true);
    click(buttons[0]);
    expect(onSelect).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });
});
