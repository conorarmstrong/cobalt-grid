/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart } from '../parts';

defineCobaltGridElement();

// The chat part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

const ROWS = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, team: i % 2 ? 'a' : 'b', qty: i * 3 }));
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'team', title: 'Team', width: 90 },
  { key: 'qty', title: 'Qty', width: 90, dataType: 'number' as const },
];
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const flush = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function open(onAsk: (...a: never[]) => unknown, extra: Row = {}): Promise<El> {
  const el = document.createElement('cobalt-grid') as El;
  el.setAttribute('editable', '');
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = ROWS;
  el.chat = { onAsk, ...extra };
  await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
  // The audit log comes with the editing part. A step run before then is not logged, so the tests wait for it.
  await until(() => expect(el.audit).not.toBeNull());
  q(el, '.cg-chat-btn')!.click();
  await until(() => expect(q(el, '.cg-chat-panel')).not.toBeNull());
  return el;
}
async function ask(el: El, text: string): Promise<void> {
  const input = q(el, '.cg-chat-input') as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  (q(el, '.cg-chat-form button[type="submit"]') as HTMLButtonElement).click();
  await until(() => expect(q(el, '.cg-chat-pending')).toBeNull());
  await flush(10);
}
const log = (el: El) => q(el, '.cg-chat-log')!.textContent;

describe('chat', () => {
  it('shows proposed edits, and writes them only when they are applied', async () => {
    const proposal = (value: number) => ({ toolCalls: [{ name: 'proposeEdits', arguments: { summary: 'Raise n1', edits: [{ rowId: 1, colKey: 'qty', value }] } }] });
    const onAsk = vi.fn().mockResolvedValueOnce(proposal(500)).mockResolvedValueOnce({ content: 'ok' }).mockResolvedValueOnce(proposal(7)).mockResolvedValueOnce({ content: 'ok' });
    const el = await open(onAsk, { proposeEdits: true });
    const qty = () => el.gridEngine.getRowById(1).data.qty;
    const press = (label: string) => all(el, '.cg-chat-msg button').find((b) => b.textContent === label)!.click();
    await ask(el, 'raise n1');
    expect(q(el, '.cg-chat-changes')!.textContent).toBe('1, Qty: 0 500');
    expect(qty()).toBe(0);
    press('Apply');
    expect(qty()).toBe(500);
    press('Undo');
    expect(qty()).toBe(0);
    await ask(el, 'again');
    press('Cancel');
    expect(qty()).toBe(0);
    expect(el.audit.getProposals().map((p: { status: string }) => p.status)).toEqual(['rolled-back', 'rejected']);
  });

  it('logs a step taken before the editing code has loaded', async () => {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = COLUMNS;
    el.rows = ROWS;
    const onAsk = vi
      .fn()
      .mockResolvedValueOnce({ toolCalls: [{ id: 'c1', name: 'updateCells', args: { updates: [{ rowId: 1, columnKey: 'name', value: 'early' }] } }] })
      .mockResolvedValueOnce({ text: 'done' });
    el.chat = { onAsk };
    await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
    q(el, '.cg-chat-btn')!.click();
    await until(() => expect(q(el, '.cg-chat-panel')).not.toBeNull());
    await ask(el, 'rename');
    // The step waits for the editing code, which is slower to arrive on a loaded machine
    await until(() => expect(el.audit?.getLog().filter((e: { action: string }) => e.action === 'ai-tool')).toHaveLength(1));
  });

  /** Holds the audit log back, as before the editing code has loaded: `release` lets the load finish */
  function holdEditing(): { release(): void; stop(): void } {
    let loaded = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = () => ((loaded = true), r())));
    const real = Object.getOwnPropertyDescriptor(CobaltGridElement.prototype, 'audit')!.get!;
    vi.spyOn(CobaltGridElement.prototype, 'audit', 'get').mockImplementation(function (this: unknown) {
      return loaded ? real.call(this) : null;
    });
    vi.spyOn(editingPart, 'load').mockImplementation(() => gate as never);
    return { release, stop: () => vi.restoreAllMocks() };
  }

  async function plain(onAsk: (...a: never[]) => unknown): Promise<El> {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = COLUMNS;
    el.rows = ROWS;
    el.chat = { onAsk };
    await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
    q(el, '.cg-chat-btn')!.click();
    await until(() => expect(q(el, '.cg-chat-panel')).not.toBeNull());
    return el;
  }
  const submit = (el: El, text: string) => {
    const input = q(el, '.cg-chat-input') as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    (q(el, '.cg-chat-form button[type="submit"]') as HTMLButtonElement).click();
  };

  it('starts one question when Enter comes twice before the editing code has loaded, and keeps the second text', async () => {
    const onAsk = vi.fn().mockResolvedValue({ content: 'ok' });
    const el = await plain(onAsk);
    const hold = holdEditing();
    submit(el, 'first');
    submit(el, 'second');
    expect((q(el, '.cg-chat-input') as HTMLInputElement).value).toBe('second');
    hold.release();
    await until(() => expect(onAsk).toHaveBeenCalledTimes(1));
    await flush(60);
    expect(onAsk).toHaveBeenCalledTimes(1);
    hold.stop();
  });

  it('shows an error and runs no tool when the editing code cannot load', async () => {
    const onAsk = vi.fn().mockResolvedValue({ toolCalls: [{ id: 'c1', name: 'sort', arguments: { sort: [{ colKey: 'qty', direction: 'asc' }] } }] });
    const el = await plain(onAsk);
    const hold = holdEditing();
    vi.spyOn(editingPart, 'load').mockRejectedValue(new Error('offline'));
    submit(el, 'sort it');
    await until(() => expect(q(el, '.cg-chat-error')).not.toBeNull());
    expect(q(el, '.cg-chat-error')!.textContent).toContain('could not answer');
    expect(onAsk).not.toHaveBeenCalled();
    expect(el.gridEngine.getState().sortModel).toEqual([]);
    expect((q(el, '.cg-chat-input') as HTMLInputElement).value).toBe('sort it');
    hold.stop();
  });

  it('loads nothing and draws no button until the property is set', async () => {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = COLUMNS;
    el.rows = ROWS;
    await flush();
    expect(q(el, '.cg-chat-btn')).toBeNull();
  });

  it('runs the tool calls the model asks for through the grid\'s tools, loops until it answers, and logs them', async () => {
    const onAsk = vi
      .fn()
      .mockResolvedValueOnce({ toolCalls: [{ name: 'filter', arguments: { filters: [{ colKey: 'team', operator: 'equals', value: 'a' }] } }, { name: 'sort', arguments: { sort: [{ colKey: 'qty', direction: 'desc' }] } }] })
      .mockResolvedValueOnce({ content: 'Done.' });
    const el = await open(onAsk);
    await ask(el, 'show team a by qty');
    expect(onAsk).toHaveBeenCalledTimes(2);
    const [first, tools] = onAsk.mock.calls[0]!;
    expect(first[0].role).toBe('system');
    expect(first[0].content).toContain('"columns"');
    expect(first.at(-1)).toEqual({ role: 'user', content: 'show team a by qty' });
    // Charts are off, so the model is not offered that tool
    expect(tools.map((t: { name: string }) => t.name)).toEqual(['filter', 'sort', 'group', 'select', 'summarise']);
    expect(onAsk.mock.calls[1]![0].filter((m: { role: string }) => m.role === 'tool')).toHaveLength(2);
    const s = el.gridEngine.getState();
    expect(s.filters).toHaveLength(1);
    expect(s.sortModel).toEqual([{ colKey: 'qty', direction: 'desc' }]);
    expect(log(el)).toContain('Done.');
    expect(el.audit.getLog().filter((e: { action: string }) => e.action === 'ai-tool')).toHaveLength(2);
  });

  it('undoes a step from the list and logs the undo', async () => {
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'qty', direction: 'asc' }] } }] }).mockResolvedValueOnce({ content: 'ok' });
    const el = await open(onAsk);
    await ask(el, 'sort');
    expect(el.gridEngine.getState().sortModel).toHaveLength(1);
    all(el, '.cg-chat-msg button').find((b) => b.textContent === 'Undo')!.click();
    expect(el.gridEngine.getState().sortModel).toEqual([]);
    expect(el.audit.getLog().at(-1)).toMatchObject({ action: 'undo', actor: 'user' });
    expect(all(el, '.cg-chat-msg button').some((b) => b.textContent === 'Undo')).toBe(false);
  });

  it('shows a refusal without changing the grid, and a model failure as an alert', async () => {
    const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'sort', arguments: { sort: [{ colKey: 'ghost', direction: 'asc' }] } }] }).mockRejectedValueOnce(new Error('offline'));
    const el = await open(onAsk);
    await ask(el, 'sort ghost');
    expect(q(el, '.cg-chat-refused')!.textContent).toContain('Refused');
    expect(el.gridEngine.getState().sortModel).toEqual([]);
    expect(q(el, '[role="alert"]')!.textContent).toContain('offline');
  });

  it('stops after maxToolRounds', async () => {
    const onAsk = vi.fn().mockResolvedValue({ toolCalls: [{ name: 'group', arguments: { columns: [] } }] });
    const el = await open(onAsk, { maxToolRounds: 2 });
    await ask(el, 'loop');
    expect(onAsk).toHaveBeenCalledTimes(2);
  });

  it('never sends a history that starts on a tool message', async () => {
    const seen: string[] = [];
    const calls = Array.from({ length: 8 }, () => ({ name: 'group', arguments: { columns: [] } }));
    const onAsk = vi.fn(async (messages: Array<{ role: string }>) => {
      seen.push(messages[1]!.role);
      return { toolCalls: calls };
    });
    const el = await open(onAsk as never, { maxToolRounds: 8 });
    await ask(el, 'loop');
    await ask(el, 'again');
    expect(onAsk).toHaveBeenCalledTimes(16);
    expect(seen.every((r) => r === 'user')).toBe(true);
  });

  it('keeps the conversation when the panel is closed and opened again, and when the element is moved', async () => {
    const onAsk = vi.fn().mockResolvedValue({ content: 'Hello back.' });
    const el = await open(onAsk);
    await ask(el, 'hi');
    expect(log(el)).toContain('Hello back.');
    q(el, '.cg-chat-btn')!.click();
    expect(q(el, '.cg-chat-panel')).toBeNull();
    expect(q(el, '.cg-chat-btn')!.getAttribute('aria-expanded')).toBe('false');
    q(el, '.cg-chat-btn')!.click();
    expect(log(el)).toContain('Hello back.');
    el.remove();
    document.body.append(el);
    await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
    await el.openChat();
    expect(log(el)).toContain('Hello back.');
    await ask(el, 'again');
    expect(onAsk.mock.calls.at(-1)![0].filter((m: { role: string }) => m.role === 'assistant')).toHaveLength(1);
  });

  it('opens and closes by method and by Escape, and goes with the option', async () => {
    const el = await open(vi.fn().mockResolvedValue({}));
    await el.closeChat();
    expect(q(el, '.cg-chat-panel')).toBeNull();
    await el.openChat();
    expect(q(el, '.cg-chat-panel')).not.toBeNull();
    (q(el, '.cg-chat-input') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(q(el, '.cg-chat-panel')).toBeNull();
    el.chat = undefined;
    await until(() => expect(q(el, '.cg-chat-btn')!.hidden).toBe(true));
  });

  describe('createChart', () => {
    const spec = { type: 'bar', title: 'By team', category: 'team', series: ['qty'], aggregation: 'sum' };
    const names = (onAsk: ReturnType<typeof vi.fn>) => onAsk.mock.calls[0]![1].map((t: { name: string }) => t.name);

    it('is offered and makes a chart model when charts are on, with an event, a log entry and an undo', async () => {
      const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'createChart', arguments: spec }] }).mockResolvedValueOnce({ content: 'Charted.' });
      const el = document.createElement('cobalt-grid') as El;
      el.setAttribute('editable', '');
      el.setAttribute('enable-charts', '');
      document.body.appendChild(el);
      el.columns = COLUMNS;
      el.rows = ROWS;
      const changes: Array<{ change: { type: string } }> = [];
      el.addEventListener('cobalt-chart-change', (e) => changes.push((e as CustomEvent).detail));
      el.chat = { onAsk };
      await until(() => expect(el.audit).not.toBeNull());
      await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
      q(el, '.cg-chat-btn')!.click();
      await until(() => expect(q(el, '.cg-chat-panel')).not.toBeNull());
      await ask(el, 'chart it');
      expect(names(onAsk)).toContain('createChart');
      await until(() => expect(el.chartModels).toHaveLength(1));
      expect(el.chartModels[0]).toMatchObject({ type: 'bar', title: 'By team', category: 'team', series: ['qty'], aggregation: 'sum' });
      expect(changes.map((c) => c.change.type)).toEqual(['created']);
      expect(el.audit.getLog().filter((e: { action: string }) => e.action === 'ai-tool')).toHaveLength(1);
      const undo = all(el, '.cg-chat-msg button').find((b) => b.textContent === 'Undo')!;
      undo.click();
      await until(() => expect(el.chartModels).toHaveLength(0));
      expect(changes.map((c) => c.change.type)).toEqual(['created', 'removed']);
    });

    it('refuses an unknown column and makes no chart', async () => {
      const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'createChart', arguments: { ...spec, category: 'nope' } }] }).mockResolvedValueOnce({ content: 'ok' });
      const el = document.createElement('cobalt-grid') as El;
      el.setAttribute('editable', '');
      el.setAttribute('enable-charts', '');
      document.body.appendChild(el);
      el.columns = COLUMNS;
      el.rows = ROWS;
      el.chat = { onAsk };
      await until(() => expect(el.audit).not.toBeNull());
      await until(() => expect(q(el, '.cg-chat-btn')).not.toBeNull());
      q(el, '.cg-chat-btn')!.click();
      await until(() => expect(q(el, '.cg-chat-panel')).not.toBeNull());
      await ask(el, 'chart it');
      await flush(100);
      expect(el.chartModels ?? []).toHaveLength(0);
      expect(log(el)).toContain('Refused');
    });

    it('is not offered when charts are off, and a call for it is refused', async () => {
      const onAsk = vi.fn().mockResolvedValueOnce({ toolCalls: [{ name: 'createChart', arguments: spec }] }).mockResolvedValueOnce({ content: 'ok' });
      const el = await open(onAsk);
      await ask(el, 'chart it');
      expect(names(onAsk)).not.toContain('createChart');
      await flush(100);
      expect(el.chartModels ?? []).toHaveLength(0);
      expect(log(el)).toContain('Refused');
    });
  });
});
