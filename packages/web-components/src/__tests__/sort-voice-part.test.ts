/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', width: 100, sortable: true },
    { key: 'price', title: 'Price', dataType: 'number', width: 100, sortable: true },
  ];
  el.rows = [
    { id: 1, name: 'b-10', price: 30 },
    { id: 2, name: 'a-2', price: 10 },
    { id: 3, name: 'c-1', price: 20 },
  ];
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const names = (el: El) => el.gridEngine.getState().visibleRows.map((r) => (r.data as Row).name);
const flush = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));
afterEach(() => {
  document.body.replaceChildren();
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
});

describe('sortTypes, postSort and sortWorker', () => {
  it('sorts by a named sort type of the element', async () => {
    const el = mount();
    el.columns = [{ key: 'name', title: 'Name', width: 100, sortable: true, sortType: 'byLast' }, { key: 'price', title: 'Price', width: 100 }];
    el.sortTypes = { byLast: (a: unknown, b: unknown) => String(a).slice(-1).localeCompare(String(b).slice(-1)) };
    await flush();
    el.gridEngine.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    await vi.waitFor(() => expect(names(el)).toEqual(['c-1', 'a-2', 'b-10'].sort((x, y) => x.slice(-1).localeCompare(y.slice(-1)))));
  });

  it('runs postSort after sorting, and clearing it puts the order back', async () => {
    const el = mount();
    el.postSort = (rows: any[]) => [...rows].reverse();
    await flush();
    el.gridEngine.setSortModel([{ colKey: 'price', direction: 'asc' }]);
    await vi.waitFor(() => expect(names(el)).toEqual(['b-10', 'c-1', 'a-2']));
    el.postSort = undefined;
    await vi.waitFor(() => expect(names(el)).toEqual(['a-2', 'c-1', 'b-10']));
  });

  it('gives the sort worker to the engine', async () => {
    const el = mount();
    const worker = { postMessage: vi.fn(), addEventListener: vi.fn(), terminate: vi.fn() };
    const spy = vi.spyOn(el.gridEngine, 'setSortOptions');
    el.sortWorker = { worker, minRows: 10 };
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls.at(-1)![0]).toMatchObject({ sortWorker: { minRows: 10 } });
  });
});

describe('the plain-language filter box', () => {
  it('draws a box in the toolbar and applies the answer of the hook', async () => {
    const el = mount();
    el.naturalLanguageFilter = async () => [{ colKey: 'price', operator: 'gt', value: 15 }];
    await vi.waitFor(() => expect(q(el, 'form.cg-ask input')).not.toBeNull());
    const input = q(el, 'form.cg-ask input') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('Ask in plain words');
    input.value = 'dear things';
    (q(el, 'form.cg-ask') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(q(el, '.cg-ask-note').textContent).toContain('Applied'));
    expect(el.gridEngine.getState().filters).toEqual([expect.objectContaining({ colKey: 'price' })]);
    expect(names(el).sort()).toEqual(['b-10', 'c-1']);
    const chips = Array.from(el.shadowRoot!.querySelectorAll('.cg-ask-chip')).map((c) => c.textContent);
    expect(chips).toHaveLength(1);
    expect(chips[0]).toMatch(/> 15$/);
    expect(q(el, '.cg-ask-chips').getAttribute('aria-hidden')).toBe('true');
    // Undo puts the grid back
    const undo = Array.from(el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.cg-ask button')).find((b) => b.textContent === 'Undo')!;
    expect(undo.hidden).toBe(false);
    undo.click();
    expect(names(el)).toHaveLength(3);
    expect(el.shadowRoot!.querySelectorAll('.cg-ask-chip')).toHaveLength(0);
  });

  it('answers with the built-in parser for true, and for a hook that throws', async () => {
    const el = mount();
    el.naturalLanguageFilter = true;
    await vi.waitFor(() => expect(q(el, 'form.cg-ask input')).not.toBeNull());
    (q(el, 'form.cg-ask input') as HTMLInputElement).value = 'price over 15';
    (q(el, 'form.cg-ask') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(q(el, '.cg-ask-note').textContent).toContain('Applied'));
    expect(names(el).sort()).toEqual(['b-10', 'c-1']);
    el.gridEngine.clearFilters();
    el.naturalLanguageFilter = async () => {
      throw new Error('model down');
    };
    await flush();
    (q(el, 'form.cg-ask input') as HTMLInputElement).value = 'price over 25';
    (q(el, 'form.cg-ask') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(names(el)).toEqual(['b-10']));
  });

  it('waits for the model as long as aiTimeoutMs, then the built-in parser answers', async () => {
    const el = mount();
    el.naturalLanguageFilter = () => new Promise<never>(() => undefined);
    el.aiTimeoutMs = 40;
    await vi.waitFor(() => expect(q(el, 'form.cg-ask input')).not.toBeNull());
    (q(el, 'form.cg-ask input') as HTMLInputElement).value = 'price over 15';
    (q(el, 'form.cg-ask') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(names(el).sort()).toEqual(['b-10', 'c-1']));
  });

  it('refuses an answer that names a column the grid does not have', async () => {
    const el = mount();
    el.naturalLanguageFilter = async () => [{ colKey: 'secret', operator: 'equals', value: 1 }];
    await vi.waitFor(() => expect(q(el, 'form.cg-ask input')).not.toBeNull());
    (q(el, 'form.cg-ask input') as HTMLInputElement).value = 'zzz qqq';
    (q(el, 'form.cg-ask') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(q(el, '.cg-ask-note').textContent).not.toBe(''));
    expect(el.gridEngine.getState().filters.some((f) => f.colKey === 'secret')).toBe(false);
  });

  it('is taken away when the property is cleared', async () => {
    const el = mount();
    el.naturalLanguageFilter = true;
    await vi.waitFor(() => expect(q(el, 'form.cg-ask')).not.toBeNull());
    el.naturalLanguageFilter = undefined;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('form.cg-ask')).toBeNull());
  });
});

describe('voice input', () => {
  class FakeRecognition {
    static last: FakeRecognition | null = null;
    lang = '';
    continuous = true;
    interimResults = false;
    onresult: ((e: any) => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    started = false;
    constructor() {
      FakeRecognition.last = this;
    }
    start() {
      this.started = true;
    }
    stop() {
      this.onend?.();
    }
    abort() {}
    say(text: string) {
      this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    }
  }

  it('puts a disabled microphone with a reason beside the search box when the browser has no recognition', async () => {
    const el = mount({ 'enable-voice-input': '' });
    await vi.waitFor(() => expect(q(el, '.toolbar .cg-voice')).not.toBeNull());
    const b = q(el, '.toolbar .cg-voice') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe('Voice input is not available in this browser');
  });

  it('listens, and puts the words in the search box', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    const el = mount();
    el.enableVoiceInput = { lang: 'en-IE' };
    await vi.waitFor(() => expect(q(el, '.toolbar .cg-voice')).not.toBeNull());
    const b = q(el, '.toolbar .cg-voice') as HTMLButtonElement;
    expect(b.getAttribute('aria-pressed')).toBe('false');
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(FakeRecognition.last!.lang).toBe('en-IE');
    expect(FakeRecognition.last!.interimResults).toBe(true);
    expect(q(el, '.toolbar .cg-voice [role=status]').textContent).toBe('Listening');
    FakeRecognition.last!.say('a-2');
    expect((q(el, '.toolbar input[type=search]') as HTMLInputElement).value).toBe('a-2');
    expect(el.gridEngine.getState().quickSearch).toBe('a-2');
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('false');
  });

  it('adds the words to the text in the editor of a cell', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    const el = mount({ editable: '' });
    el.enableVoiceInput = true;
    await flush(80);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    const open = () => q(el, `${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci="0"]`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await vi.waitFor(() => {
      if (!el.shadowRoot!.querySelector('.cg-cell-editor')) open();
      expect(el.shadowRoot!.querySelector('.cg-cell-editor')).not.toBeNull();
    });
    const input = el.shadowRoot!.querySelector<HTMLInputElement>('.cg-cell-editor')!;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-editor-voice .cg-voice')).not.toBeNull());
    (el.shadowRoot!.querySelector('.cg-editor-voice .cg-voice') as HTMLButtonElement).click();
    FakeRecognition.last!.say('more');
    expect(input.value).toBe('b-10 more');
  });
});
