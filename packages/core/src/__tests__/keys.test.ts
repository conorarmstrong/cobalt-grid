import { describe, expect, it } from 'vitest';
import { KEY_STAGES, runKeyChain, toKeyDesc, type KeyDesc, type KeyHandler } from '../controller/index.js';

const ev = (init: Partial<KeyboardEventInit> & { key: string }): KeyboardEvent => new KeyboardEvent('keydown', { bubbles: true, ...init });
const k = (over: Partial<KeyDesc> = {}): KeyDesc => ({ ...toKeyDesc(ev({ key: 'a' }), false, false, 'body'), ...over });
const ctx = { engine: null as never, view: null, editing: false, headerFocused: false };

describe('toKeyDesc', () => {
  it('copies the key and reports the platform modifier as mod', () => {
    const e = ev({ key: 'c', code: 'KeyC', ctrlKey: true, shiftKey: true });
    expect(toKeyDesc(e, false, false, 'body')).toMatchObject({ key: 'c', code: 'KeyC', ctrl: true, meta: false, shift: true, alt: false, mod: true, rtl: false, target: 'body', repeat: false });
    expect(toKeyDesc(e, true, true, 'header')).toMatchObject({ mod: false, rtl: true, target: 'header' });
    expect(toKeyDesc(ev({ key: 'v', metaKey: true }), false, true, 'body').mod).toBe(true);
  });
});

describe('runKeyChain', () => {
  const h = (id: string, result: 'handled' | 'pass', log: string[]): KeyHandler<unknown> => ({ id, key: () => (log.push(id), result) });

  it('runs the stages in the documented order', () => {
    const log: string[] = [];
    const stages = Object.fromEntries(KEY_STAGES.map((s) => [s, [h(s, 'pass', log)]]));
    expect(runKeyChain(stages, k(), ev({ key: 'a' }), ctx)).toBe('pass');
    expect(log).toEqual(['adapter', 'editor', 'header', 'feature', 'gesture', 'clipboard', 'view', 'editStart']);
  });

  it('stops at the first handler that handles, in handler order inside a stage', () => {
    const log: string[] = [];
    const stages = { adapter: [h('one', 'pass', log), h('two', 'handled', log), h('three', 'handled', log)], view: [h('view', 'handled', log)] };
    expect(runKeyChain(stages, k(), ev({ key: 'a' }), ctx)).toBe('handled');
    expect(log).toEqual(['one', 'two']);
  });

  it('lets the clipboard stage arm without consuming the key', () => {
    const log: string[] = [];
    const stages = { clipboard: [h('clip', 'handled', log)], view: [h('view', 'handled', log)] };
    expect(runKeyChain(stages, k(), ev({ key: 'c' }), ctx)).toBe('handled');
    expect(log).toEqual(['clip', 'view']);
    expect(runKeyChain({ clipboard: [h('clip', 'handled', [])] }, k(), ev({ key: 'c' }), ctx)).toBe('pass');
  });

  it('gives a key from framework content only the adapter and clipboard stages', () => {
    const log: string[] = [];
    const stages = Object.fromEntries(KEY_STAGES.map((s) => [s, [h(s, 'pass', log)]]));
    runKeyChain(stages, k({ target: 'slotContent' }), ev({ key: 'a' }), ctx);
    expect(log).toEqual(['adapter', 'clipboard']);
  });
});
