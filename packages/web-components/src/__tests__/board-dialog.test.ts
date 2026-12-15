import { afterEach, describe, expect, it, vi } from 'vitest';
import { itemDialog, scopeDialog } from '../ext/board-ui';

const t = (k: string) => k;
const FIELDS = [{ key: 'title', label: 'Title', type: 'text' as const, value: 'a' }];

function shadow() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const opener = document.createElement('button');
  const layer = document.createElement('div');
  root.append(opener, layer);
  opener.focus();
  return { root, opener, layer };
}
const key = (n: Element, k: string, init: KeyboardEventInit = {}) => n.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
afterEach(() => document.body.replaceChildren());

describe('dialog focus inside a shadow root', () => {
  it('gives focus back to the invoking element after Cancel, Escape, Save and Delete', () => {
    for (const how of ['cancel', 'escape', 'save', 'delete']) {
      const { root, opener, layer } = shadow();
      expect(root.activeElement).toBe(opener);
      let close = () => {};
      close = itemDialog(layer as HTMLElement, t as never, {
        heading: 'h', fields: FIELDS,
        onSave: () => void close(),
        onDelete: () => close(),
        onClose: () => close(),
      });
      expect(root.activeElement).not.toBe(opener);
      const box = layer.querySelector('.cg-dlg')!;
      if (how === 'escape') key(box, 'Escape');
      else if (how === 'cancel') [...box.querySelectorAll('button')].find((b) => b.textContent === 'itemCancel')!.click();
      else if (how === 'save') box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      else {
        const del = box.querySelector<HTMLElement>('.cg-dlg-del')!;
        del.click();
        del.click();
      }
      expect(root.activeElement, how).toBe(opener);
    }
  });

  it('does the same for the scope box', () => {
    const { root, opener, layer } = shadow();
    const close = scopeDialog(layer, t as never, { kind: 'edit', canOne: true, canFollow: true, onPick: () => close(), onClose: () => close() });
    layer.querySelector<HTMLElement>('[data-scope="all"]')!.click();
    expect(root.activeElement).toBe(opener);
  });

  it('keeps Tab in the box after a click on its text, and ignores Escape while composing', () => {
    const { root, layer } = shadow();
    const onClose = vi.fn();
    itemDialog(layer, t as never, { heading: 'h', fields: FIELDS, onSave: () => undefined, onClose });
    const box = layer.querySelector<HTMLElement>('.cg-dlg')!;
    expect(box.tabIndex).toBe(-1);
    (root.activeElement as HTMLElement).blur();
    box.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(box.contains(root.activeElement)).toBe(true);
    key(box, 'Escape', { isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    key(box, 'Escape');
    expect(onClose).toHaveBeenCalled();
  });
});
