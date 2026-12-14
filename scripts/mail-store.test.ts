import { describe, expect, it, vi } from 'vitest';
import { createMailStore } from '../apps/demos/src/demos/mail-data';

describe('the mail demo store', () => {
  it('moves and deletes thousands of conversations without a splice for each', () => {
    const store = createMailStore();
    const all = store.conversationsIn('inbox').concat(store.conversationsIn('archive'));
    const ids = all.map((c) => c.id);
    expect(ids.length).toBeGreaterThan(1000);
    const movedUnread = all.reduce((n, c) => n + c.unread, 0);
    const deletedUnread = store.unreadIn('deleted');
    const splice = vi.spyOn(Array.prototype, 'splice');
    const start = performance.now();
    const changed = store.moveTo(ids, 'receipts');
    store.remove(ids);
    const spliced = splice.mock.calls.length;
    splice.mockRestore();
    expect(spliced).toBeLessThan(20);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(changed).toContain('receipts');
    expect(store.countIn('inbox') + store.countIn('archive')).toBe(0);
    expect(ids.every((id) => store.getConversation(id)?.folderId === 'deleted')).toBe(true);
    expect(store.unreadIn('inbox') + store.unreadIn('archive')).toBe(0);
    expect(store.unreadIn('deleted')).toBe(deletedUnread + movedUnread);
    expect(store.countIn('deleted')).toBeGreaterThanOrEqual(ids.length);
  });
});
