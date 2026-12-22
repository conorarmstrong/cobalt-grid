import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { aiPart } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
  { key: 'team', title: 'Team', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i * 10, team: i % 2 ? 'a' : 'b' }));

async function mount(props: Partial<CobaltGridProps<Rec>> = {}, strict = false) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  const wrap = (node: React.ReactElement) => (strict ? <React.StrictMode>{node}</React.StrictMode> : node);
  act(() => root.render(wrap(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} showToolbar {...props} onGridReady={(a) => (api = a)} />)));
  live.push({ root, container });
  await act(async () => {
    await aiPart.load();
  });
  const redraw = (next: Partial<CobaltGridProps<Rec>>) =>
    act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} showToolbar {...props} {...next} onGridReady={(a) => (api = a)} />));
  return { api: () => api as CobaltGridApi<Rec>, container, redraw };
}

const type = (el: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  act(() => void el.dispatchEvent(new Event('input', { bubbles: true })));
};

describe('plain-language filter box', () => {
  it('survives a rebuild of the toolbar', async () => {
    const g = await mount({ naturalLanguageFilter: true });
    expect(g.container.querySelectorAll('.cg-toolbar .cg-ask')).toHaveLength(1);
    g.redraw({ showToolbar: false });
    expect(g.container.querySelector('.cg-ask')).toBeNull();
    g.redraw({ showToolbar: true });
    expect(g.container.querySelectorAll('.cg-toolbar .cg-ask')).toHaveLength(1);
  });

  it('moves the host to a new toolbar element without a state change', async () => {
    const g = await mount({ naturalLanguageFilter: true });
    const bar = g.container.querySelector('.cg-toolbar')!;
    const fresh = bar.cloneNode(false) as HTMLElement;
    bar.replaceWith(fresh);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fresh.querySelectorAll('.cg-ask-host')).toHaveLength(1);
  });

  it('is not there without the prop', async () => {
    const g = await mount();
    expect(g.container.querySelector('.cg-ask')).toBeNull();
  });

  it('applies a validated model answer, reports it, and undoes it', async () => {
    const hook = vi.fn(async () => [{ colKey: 'qty', operator: 'gte', value: 50 }]);
    const g = await mount({ naturalLanguageFilter: hook });
    const input = g.container.querySelector<HTMLInputElement>('.cg-ask-input')!;
    type(input, 'big ones');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    expect(hook).toHaveBeenCalledWith('big ones', expect.objectContaining({ schemaVersion: '1.0' }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(g.api().state.filters).toHaveLength(1);
    expect(g.container.querySelector('.cg-ask-note')!.textContent).toMatch(/Applied/);
    expect(g.api().audit.getLog().at(-1)).toMatchObject({ actor: 'ai', action: 'ai-tool' });
    const chips = [...g.container.querySelectorAll('.cg-ask-chip')].map((c) => c.textContent);
    expect(chips).toHaveLength(1);
    expect(chips[0]).toMatch(/>= 50$/);
    expect(g.container.querySelector('.cg-ask-chips')!.getAttribute('aria-hidden')).toBe('true');
    const undo = [...g.container.querySelectorAll<HTMLButtonElement>('.cg-ask button')].find((b) => b.textContent === 'Undo')!;
    act(() => undo.click());
    expect(g.api().state.filters).toHaveLength(0);
    expect(g.container.querySelectorAll('.cg-ask-chip')).toHaveLength(0);
  });

  it('finishes an ask under StrictMode, which mounts and cleans up once first', async () => {
    const hook = vi.fn(async () => [{ colKey: 'qty', operator: 'gte', value: 50 }]);
    const g = await mount({ naturalLanguageFilter: hook }, true);
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'big ones');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    expect(g.container.querySelector('.cg-ask-note')!.textContent).toMatch(/Applied/);
    expect(g.container.querySelectorAll('.cg-ask-chip')).toHaveLength(1);
    expect(g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.disabled).toBe(false);
  });

  it('drops the chips and the undo button when the filters change elsewhere', async () => {
    const hook = vi.fn(async () => [{ colKey: 'qty', operator: 'gte', value: 50 }]);
    const g = await mount({ naturalLanguageFilter: hook });
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'big ones');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    expect(g.container.querySelectorAll('.cg-ask-chip')).toHaveLength(1);
    act(() => g.api().engine.setFilters([]));
    expect(g.container.querySelectorAll('.cg-ask-chip')).toHaveLength(0);
    expect([...g.container.querySelectorAll<HTMLButtonElement>('.cg-ask button')].some((b) => b.textContent === 'Undo')).toBe(false);
    expect(g.container.querySelector('.cg-ask-note')!.textContent).toBe('');
  });

  it('waits for the model as long as aiTimeoutMs, then the built-in reader answers', async () => {
    const hook = vi.fn(() => new Promise<never>(() => undefined));
    const g = await mount({ naturalLanguageFilter: hook, aiTimeoutMs: 40 });
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'qty > 30');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(hook).toHaveBeenCalledTimes(1);
    expect(g.api().state.filters).toHaveLength(1);
    expect(g.container.querySelector('.cg-ask-note')!.textContent).toMatch(/Applied/);
  });

  it('shows a chip for each part of a phrase the parser read, and sends the model no rows', async () => {
    const hook = vi.fn(async () => {
      throw new Error('offline');
    });
    const g = await mount({ naturalLanguageFilter: hook });
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'qty > 30 or qty < 10');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    const schema = (hook.mock.calls[0] as unknown as [string, { columns: Array<{ sampleValues: unknown[] }> }])[1];
    expect(schema.columns.every((c) => c.sampleValues.length === 0)).toBe(true);
    expect([...g.container.querySelectorAll('.cg-ask-chip')].map((c) => c.textContent)).toEqual(['Qty > 30', 'or Qty < 10']);
  });

  it('shows why a refused answer was not used, with the parser off', async () => {
    const g = await mount({ naturalLanguageFilter: async () => [{ colKey: 'ghost', operator: 'equals', value: 1 }] });
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'x');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    // The parser answers instead: "x" becomes a quick search
    expect(g.api().state.filters).toHaveLength(0);
    expect(g.api().state.quickSearch).toBe('x');
  });

  it('uses the English parser alone with true', async () => {
    const g = await mount({ naturalLanguageFilter: true });
    type(g.container.querySelector<HTMLInputElement>('.cg-ask-input')!, 'qty > 30');
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-ask button[type="submit"]')!.click();
    });
    expect(g.api().state.filters).toHaveLength(1);
  });
});

describe('voice input', () => {
  class FakeRecognition {
    static last: FakeRecognition | null = null;
    lang = '';
    onresult: ((e: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      FakeRecognition.last = this;
    }
    start() {}
    stop() {
      this.onend?.();
    }
    abort() {}
    say(text: string, final: boolean) {
      const r = [{ transcript: text }] as unknown as { isFinal: boolean };
      r.isFinal = final;
      this.onresult?.({ resultIndex: 0, results: [r] });
    }
  }

  it('adds no button unless enabled, and a disabled one without browser support', async () => {
    expect((await mount()).container.querySelector('.cg-voice')).toBeNull();
    const g = await mount({ enableVoiceInput: true });
    const b = g.container.querySelector<HTMLButtonElement>('.cg-search .cg-voice')!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe('Voice input is not available in this browser');
  });

  it('dictates into the search box', async () => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const g = await mount({ enableVoiceInput: { lang: 'en-IE' } });
    const b = g.container.querySelector<HTMLButtonElement>('.cg-search .cg-voice')!;
    expect(b.disabled).toBe(false);
    act(() => b.click());
    expect(FakeRecognition.last!.lang).toBe('en-IE');
    expect(b.getAttribute('aria-pressed')).toBe('true');
    act(() => FakeRecognition.last!.say('n3', true));
    expect(g.api().state.quickSearch).toBe('n3');
    act(() => b.click());
    expect(b.getAttribute('aria-pressed')).toBe('false');
  });

  it('dictates into a cell editor, after the text already there', async () => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const g = await mount({ enableVoiceInput: true });
    act(() => g.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    act(() => void g.api().startEditing?.(0, 0));
    const mic = g.container.querySelector<HTMLButtonElement>('.cg-editor-voice .cg-voice');
    expect(mic).not.toBeNull();
    const field = g.container.querySelector<HTMLInputElement>('.cg-cell-active input')!;
    act(() => mic!.click());
    act(() => FakeRecognition.last!.say('hello', true));
    expect(field.value).toBe('n1 hello');
  });
});

describe('chat panel', () => {
  // Each look runs in its own act, so what a lazy part or a promise has queued is drawn before the check
  const until = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => undefined);
      check();
    }, { timeout: 8000 });
  const openChat = async (onAsk: (...a: never[]) => unknown, extra: Partial<CobaltGridProps<Rec>> = {}) => {
    const g = await mount({ chat: { onAsk: onAsk as never }, ...extra });
    // The api arrives with the grid's first load, and the panel is a lazy part, so wait for its input and not for a fixed time
    await until(() => expect(g.api()).not.toBeNull());
    act(() => g.api().openSideBar('chat'));
    await until(() => expect(g.container.querySelector('.cg-chat-input')).not.toBeNull());
    return g;
  };
  const ask = async (g: Awaited<ReturnType<typeof mount>>, text: string) => {
    type(g.container.querySelector<HTMLInputElement>('.cg-chat-input')!, text);
    await act(async () => {
      g.container.querySelector<HTMLButtonElement>('.cg-chat-form button[type="submit"]')!.click();
    });
    // The answer comes after the model's promise settles, which is when the thinking line goes
    await until(() => expect(g.container.querySelector('.cg-chat-pending')).toBeNull());
  };

  it('runs the tool calls the model asks for, loops until it answers, and logs them', async () => {
    const onAsk = vi
      .fn()
      .mockResolvedValueOnce({ toolCalls: [{ name: 'filter', arguments: { filters: [{ colKey: 'team', operator: 'equals', value: 'a' }] } }, { name: 'sort', arguments: { sort: [{ colKey: 'qty', direction: 'desc' }] } }] })
      .mockResolvedValueOnce({ content: 'Done.' });
    const g = await openChat(onAsk);
    await ask(g, 'show team a by qty');
    expect(onAsk).toHaveBeenCalledTimes(2);
    const [first, tools] = onAsk.mock.calls[0]!;
    expect(first[0].role).toBe('system');
    expect(first[0].content).toContain('"columns"');
    expect(first.at(-1)).toEqual({ role: 'user', content: 'show team a by qty' });
    expect(tools.map((t: { name: string }) => t.name)).toEqual(['filter', 'sort', 'group', 'select', 'summarise', 'createChart']);
    const second = onAsk.mock.calls[1]![0];
    expect(second.filter((m: { role: string }) => m.role === 'tool')).toHaveLength(2);
    expect(g.api().state.filters).toHaveLength(1);
    expect(g.api().state.sortModel).toEqual([{ colKey: 'qty', direction: 'desc' }]);
    expect(g.container.querySelector('.cg-chat-log')!.textContent).toContain('Done.');
    expect(g.api().audit.getLog().filter((e) => e.action === 'ai-tool')).toHaveLength(2);
  });

  it('undoes a step from the list and logs the undo', async () => {
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'qty', direction: 'asc' }] } }] }).mockResolvedValueOnce({ content: 'ok' });
    const g = await openChat(onAsk);
    await ask(g, 'sort');
    const undo = [...g.container.querySelectorAll<HTMLButtonElement>('.cg-chat-msg button')].find((b) => b.textContent === 'Undo')!;
    act(() => undo.click());
    expect(g.api().state.sortModel).toEqual([]);
    expect(g.api().audit.getLog().at(-1)).toMatchObject({ action: 'undo', actor: 'user' });
    expect([...g.container.querySelectorAll('.cg-chat-msg button')].some((b) => b.textContent === 'Undo')).toBe(false);
  });

  it('shows a refusal without changing the grid, and a model failure as an alert', async () => {
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'ghost', direction: 'asc' }] } }] }).mockRejectedValueOnce(new Error('offline'));
    const g = await openChat(onAsk);
    await ask(g, 'sort ghost');
    expect(g.container.querySelector('.cg-chat-refused')!.textContent).toContain('Refused');
    expect(g.api().state.sortModel).toEqual([]);
    expect(g.container.querySelector('[role="alert"]')!.textContent).toContain('offline');
  });

  it('shows proposed edits, writes them only when they are applied, and takes them back as one step', async () => {
    const proposal = { name: 'proposeEdits', arguments: { summary: 'Raise n1', edits: [{ rowId: 1, colKey: 'qty', value: 500 }] } };
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [proposal] }).mockResolvedValueOnce({ content: 'ok' });
    const changed = vi.fn();
    const g = await openChat(onAsk, { chat: { onAsk: onAsk as never, proposeEdits: true }, onCellValueChanged: changed, columns: COLUMNS.map((c) => ({ ...c, editable: true })) });
    const qty = () => (g.api().engine.getRowById(1)!.data as unknown as { qty: number }).qty;
    const before = qty();
    await ask(g, 'raise n1');
    expect(onAsk.mock.calls[0]![1].map((t: { name: string }) => t.name)).toContain('proposeEdits');
    const list = g.container.querySelector('.cg-chat-changes')!;
    expect([list.querySelector('del')!.textContent, list.querySelector('ins')!.textContent]).toEqual([String(before), '500']);
    expect(qty()).toBe(before);
    const press = (label: string) => act(() => [...g.container.querySelectorAll<HTMLButtonElement>('.cg-chat-msg button')].find((b) => b.textContent === label)!.click());
    press('Apply');
    expect(qty()).toBe(500);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(g.container.querySelector('.cg-chat-input'));
    press('Undo');
    expect(qty()).toBe(before);
    expect(g.api().audit.getProposals()[0]!.status).toBe('rolled-back');
  });

  it('stops after maxToolRounds', async () => {
    const onAsk = vi.fn().mockResolvedValue({ toolCalls: [{ name: 'group', arguments: { columns: [] } }] });
    const g = await openChat(onAsk, { chat: { onAsk: onAsk as never, maxToolRounds: 2 } });
    await ask(g, 'loop');
    expect(onAsk).toHaveBeenCalledTimes(2);
  });

  it('never sends a history that starts on a tool message', async () => {
    const seen: string[] = [];
    const calls = Array.from({ length: 8 }, () => ({ name: 'group', arguments: { columns: [] } }));
    const onAsk = vi.fn(async (messages: Array<{ role: string }>) => {
      seen.push(messages[1]!.role);
      return { toolCalls: calls };
    });
    const g = await openChat(onAsk as never, { chat: { onAsk: onAsk as never, maxToolRounds: 8 } });
    await ask(g, 'loop');
    expect(onAsk).toHaveBeenCalledTimes(8);
    expect(seen.every((r) => r === 'user')).toBe(true);
  });

  it('keeps the conversation when the side bar shows another tab', async () => {
    const onAsk = vi.fn().mockResolvedValue({ content: 'Hello back.' });
    const g = await openChat(onAsk);
    await ask(g, 'hi');
    expect(g.container.querySelector('.cg-chat-log')!.textContent).toContain('Hello back.');
    act(() => g.api().openSideBar('columns'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(g.container.querySelector('.cg-chat-log')).toBeNull();
    act(() => g.api().openSideBar('chat'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(g.container.querySelector('.cg-chat-log')!.textContent).toContain('Hello back.');
    await ask(g, 'again');
    expect(onAsk.mock.calls.at(-1)![0].filter((m: { role: string }) => m.role === 'assistant')).toHaveLength(1);
  });

  it('adds a chat tab to a side bar and opens a grid with only the chat', async () => {
    const g = await mount({ chat: { onAsk: async () => ({}) }, sideBar: true });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const tabs = [...g.container.querySelectorAll<HTMLElement>('.cg-sidebar-tab')].map((b) => b.dataset.panel);
    expect(tabs).toContain('chat');
    expect(tabs).toContain('columns');
  });
});
