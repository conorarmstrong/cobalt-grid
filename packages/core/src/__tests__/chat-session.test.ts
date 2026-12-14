import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createGridTools } from '../ai-tools.js';
import { askChat, chatStoreOf, recentMessages, undoChat, type ChatMessage } from '../internal/chat-session.js';

const msg = (role: ChatMessage['role'], content = ''): ChatMessage => ({ role, content });

describe('recentMessages', () => {
  it('starts at the first user message of the window, so it never opens on a tool result', () => {
    const convo = [msg('user', 'a'), msg('assistant'), msg('tool'), msg('tool'), msg('user', 'b'), msg('assistant'), msg('tool')];
    const cut = recentMessages(convo, 4);
    expect(cut[0].role).toBe('user');
    expect(cut[0].content).toBe('b');
  });

  it('falls back to the latest user message when the window holds none', () => {
    const convo = [msg('user', 'a'), msg('assistant'), msg('tool'), msg('tool'), msg('tool')];
    const cut = recentMessages(convo, 2);
    expect(cut[0]).toEqual(msg('user', 'a'));
    expect(cut).toHaveLength(5);
  });

  it('keeps a short conversation whole', () => {
    const convo = [msg('user', 'a'), msg('assistant', 'b')];
    expect(recentMessages(convo)).toEqual(convo);
  });
});

describe('the conversation of an engine', () => {
  const engine = () => new GridEngine<Record<string, unknown>>({ columns: [{ key: 'q', title: 'Q', dataType: 'number' }], rows: [{ id: 1, q: 2 }, { id: 2, q: 1 }] });

  it('is one store for each engine', () => {
    const e = engine();
    expect(chatStoreOf(e)).toBe(chatStoreOf(e));
    expect(chatStoreOf(e)).not.toBe(chatStoreOf(engine()));
  });

  it('runs a model that answers with calls, tells the listeners, and undoes a step with a log line', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    const heard = vi.fn();
    store.listeners.add(heard);
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'q', direction: 'asc' }] } }] }).mockResolvedValueOnce({ content: 'Sorted.' });
    await askChat(store, 'sort by q', { chat: () => ({ onAsk }), tools: createGridTools(e), errorText: (m) => `failed ${m}` });
    expect(store.entries.map((x) => x.kind)).toEqual(['user', 'tool', 'assistant']);
    expect(store.busy).toBe(false);
    expect(heard).toHaveBeenCalled();
    expect(e.getState().sortModel).toHaveLength(1);
    const record = vi.fn();
    undoChat(store, store.entries[1], { record });
    expect(e.getState().sortModel).toEqual([]);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'undo', actor: 'user' }));
    expect(store.entries[1].undone).toBe(true);
  });

  it('turns a throwing model into an error line and ends the busy state', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    await askChat(store, 'x', { chat: () => ({ onAsk: () => Promise.reject(new Error('offline')) }), tools: createGridTools(e), errorText: (m) => `failed ${m}` });
    expect(store.entries.at(-1)).toMatchObject({ kind: 'error', text: 'failed offline' });
    expect(store.busy).toBe(false);
  });

  it('honours at most eight calls from one reply', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    const calls = Array.from({ length: 12 }, () => ({ name: 'group', arguments: { columns: [] } }));
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: calls }).mockResolvedValueOnce({ content: 'ok' });
    await askChat(store, 'many', { chat: () => ({ onAsk }), tools: createGridTools(e), errorText: String });
    expect(store.entries.filter((x) => x.kind === 'tool')).toHaveLength(8);
  });

  it('ignores a question asked while one is running', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    let release!: () => void;
    const onAsk = vi.fn(() => new Promise<{ content: string }>((r) => (release = () => r({ content: 'done' }))));
    const deps = { chat: () => ({ onAsk }), tools: createGridTools(e), errorText: (m: string) => m };
    const first = askChat(store, 'one', deps);
    await askChat(store, 'two', deps);
    release();
    await first;
    expect(onAsk).toHaveBeenCalledTimes(1);
    expect(store.entries.filter((x) => x.kind === 'user').map((x) => x.text)).toEqual(['one']);
  });

  it('gives calls with no id a different one in every question', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    const call = { name: 'sort', arguments: { sort: [{ colKey: 'q', direction: 'asc' }] } };
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [call] }).mockResolvedValueOnce({ content: 'a' }).mockResolvedValueOnce({ toolCalls: [call] }).mockResolvedValueOnce({ content: 'b' });
    const deps = { chat: () => ({ onAsk }), tools: createGridTools(e), errorText: (m: string) => m };
    await askChat(store, 'one', deps);
    await askChat(store, 'two', deps);
    const ids = store.convo.filter((m) => m.role === 'tool').map((m) => m.toolCallId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('undoes a step once when it is asked twice', async () => {
    const e = engine();
    const store = chatStoreOf(e);
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'q', direction: 'asc' }] } }] }).mockResolvedValueOnce({ content: 'ok' });
    await askChat(store, 'sort', { chat: () => ({ onAsk }), tools: createGridTools(e), errorText: (m) => m });
    const stale = store.entries[1];
    const undo = vi.fn(stale.undo);
    stale.undo = undo;
    const record = vi.fn();
    undoChat(store, stale, { record });
    // The panel still holds the entry as it was before the first undo
    undoChat(store, stale, { record });
    expect(undo).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });
});
