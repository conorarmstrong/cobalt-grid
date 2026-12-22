import { createGridTools, type AuditGovernanceManager, type GridChartSpec } from '@cobalt-grid/core';
import { askChat, chatStoreOf, decideChat, undoChat, type ChatEntry, type ChatOptions } from '@cobalt-grid/core/internal/lazy';
import '../locale-late.js';
import { editingPart } from '../parts.js';
import type { ElementPart } from './host.js';

// The chat: a button in the toolbar opens a panel over the end side of the grid. Your model asks, the grid's own tools answer, and every
// step can be undone and is logged. The conversation is the React grid's, from `@cobalt-grid/core/internal/lazy`: the tool calls go through
// `createGridTools`, the history sent to the model never starts on a tool result, and the conversation is kept with the engine, so it is
// still there when the panel is closed and opened again. The model is offered `createChart` only while `enable-charts` is set: it makes a chart model
// through the element's own `createChart` (so it is in `chartModels`, raises `cobalt-chart-change` and loads the chart part), and its undo removes it.

const CSS = `
.cg-chat-btn[aria-expanded=true]{border-color:var(--cg-accent)}
.cg-chat-panel{position:absolute;inset-block:0;inset-inline-end:0;width:min(360px,100%);display:flex;flex-direction:column;pointer-events:auto;color:var(--cg-text);background:var(--cg-surface-elevated);border-inline-start:1px solid var(--cg-border-strong);box-shadow:var(--cg-shadow);font-size:12.5px}
.cg-chat-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;font-weight:600;border-bottom:1px solid var(--cg-border)}
.cg-chat-log{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:10px 12px}
.cg-chat-empty{margin:0;color:var(--cg-text-muted)}
.cg-chat-msg{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);background:var(--cg-bg)}
.cg-chat-user{border-color:var(--cg-accent)}
.cg-chat-refused{border-color:var(--cg-danger)}
.cg-chat-error{border-color:var(--cg-danger);color:var(--cg-danger)}
.cg-chat-who{font-size:11px;color:var(--cg-text-muted)}
.cg-chat-msg .btn{align-self:flex-start;margin-top:4px}
.cg-chat-changes{margin:4px 0 0;padding-inline-start:16px;overflow-wrap:anywhere}
.cg-chat-changes ins{font-weight:600;text-decoration:none}
.cg-chat-pending{color:var(--cg-text-muted)}
.cg-chat-form{display:flex;gap:6px;padding:8px 12px;border-top:1px solid var(--cg-border)}
.cg-chat-input{flex:1;min-width:0;background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:5px 8px}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const t = cx.ctx.t;
    const store = chatStoreOf(cx.engine);
    const chat = () => cx.prop<ChatOptions>('chat');
    // The log of the grid's editing, which is there once the editing code has loaded. A chat step waits for it, so none goes unlogged.
    const audit = () => (cx.el as unknown as { audit: AuditGovernanceManager | null }).audit;

    // The button, in the toolbar
    const toolbar = cx.slot('toolbar');
    toolbar.style.display = 'contents';
    const button = el('button', 'btn cg-chat-btn', t('chatTitle'));
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.hidden = !chat();
    toolbar.append(button);

    const layer = cx.slot('popups');
    let panel: HTMLElement | null = null;
    let stopStore: (() => void) | null = null;
    let log: HTMLElement | null = null;
    let submit: HTMLButtonElement | null = null;
    let input: HTMLInputElement | null = null;

    const draw = (): void => {
      if (!panel || !log) return;
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.replaceChildren();
      if (store.entries.length === 0) log.append(el('p', 'cg-chat-empty', t('chatEmpty')));
      for (const e of store.entries) log.append(entry(e));
      if (store.busy) {
        const wait = el('div', 'cg-chat-msg cg-chat-pending', t('chatThinking'));
        wait.setAttribute('role', 'status');
        log.append(wait);
      }
      if (near) log.scrollTop = log.scrollHeight;
      submit!.disabled = store.busy || input!.value.trim() === '';
    };

    const entry = (e: ChatEntry): HTMLElement => {
      const row = el('div', `cg-chat-msg cg-chat-${e.kind}${e.ok === false ? ' cg-chat-refused' : ''}`);
      if (e.kind === 'error') row.setAttribute('role', 'alert');
      else row.append(el('strong', 'cg-chat-who', e.kind === 'user' ? t('chatYou') : t('chatAssistant')));
      row.append(el('span', 'cg-chat-text', e.text));
      if (e.undo && !e.undone) {
        const undo = el('button', 'btn', t('chatUndo'));
        undo.type = 'button';
        undo.addEventListener('click', () => undoChat(store, e, audit()));
        row.append(undo);
      }
      if (e.proposal) {
        const list = el('ul', 'cg-chat-changes');
        const cellText = (value: unknown) => (value === null || value === undefined || value === '' ? t('announceEmptyValue') : String(value));
        for (const c of e.proposal.changes) {
          const item = el('li', undefined, `${String(c.rowId)}, ${c.title}: `);
          item.append(el('del', undefined, cellText(c.before)), ' ', el('ins', undefined, cellText(c.after)));
          list.append(item);
        }
        row.append(list);
        const decide = (label: string, step: 'approve' | 'reject' | 'rollback') => {
          const b = el('button', 'btn', label);
          b.type = 'button';
          // The log is drawn again and the button goes, so focus moves to the question box and is not lost
          b.addEventListener('click', () => {
            decideChat(store, e, step);
            input?.focus();
          });
          row.append(b);
        };
        if (!e.decision) {
          decide(t('chartApply'), 'approve');
          decide(t('chartCancel'), 'reject');
        } else if (e.decision === 'approved') decide(t('chatUndo'), 'rollback');
      }
      return row;
    };

    // The chart the model asked for goes through the element's own method, so it is made as a user's would be. The id is chosen here so the undo can remove it.
    const makeChart = (spec: GridChartSpec): (() => void) => {
      const el = cx.el as unknown as { chartModels?: Array<{ id?: string }>; createChart(m: object): Promise<unknown>; removeChart(id: string): Promise<boolean> };
      const used = new Set((el.chartModels ?? []).map((m) => m.id));
      let id = `chat-chart-${++store.seq}`;
      while (used.has(id)) id = `chat-chart-${++store.seq}`;
      void el.createChart({ ...spec, id }).catch(() => undefined);
      return () => void el.removeChart(id).catch(() => undefined);
    };

    // Set before the first wait, so a second Enter while the editing code loads does not start a second question
    let sending = false;
    const send = async (): Promise<void> => {
      const options = chat();
      const text = input!.value.trim();
      if (!options || text === '' || store.busy || sending) return;
      sending = true;
      try {
        input!.value = '';
        if (!audit()) {
          await editingPart.load().catch(() => null);
          await Promise.resolve();
        }
        // Without the log a step would run unlogged, so the question is not asked
        if (!audit()) {
          store.entries = [...store.entries, { id: ++store.seq, kind: 'error', text: t('chatError', { message: t('loadFailed') }) }];
          for (const listener of store.listeners) listener();
          if (input && input.value === '') input.value = text;
          return;
        }
        const tools = createGridTools(cx.engine, {
          actorLabel: options.actorLabel,
          audit: audit() ?? undefined,
          allow: options.allow,
          maxSelect: options.maxSelect,
          sampleRows: cx.prop<number>('aiSampleRows'),
          createChart: cx.el.hasAttribute('enable-charts') ? makeChart : undefined,
          proposeEdits: options.proposeEdits
            ? { commit: (edits, label) => cx.edit()?.commitMany(edits, label, 'api') ?? { mutations: [] }, canEdit: (col, row) => cx.ctx.isEditable(col, row) }
            : undefined,
        });
        await askChat(store, text, { chat: () => chat() ?? options, tools, errorText: (message) => t('chatError', { message }) });
      } finally {
        sending = false;
      }
    };

    const open = (): void => {
      if (panel || !chat()) return;
      panel = el('div', 'cg-chat-panel');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', t('chatTitle'));
      const head = el('div', 'cg-chat-head');
      head.append(el('span', undefined, t('chatTitle')));
      const close = el('button', 'btn', '×');
      close.type = 'button';
      close.setAttribute('aria-label', t('readerClose'));
      close.addEventListener('click', () => shut(true));
      head.append(close);
      log = el('div', 'cg-chat-log');
      log.setAttribute('role', 'log');
      log.setAttribute('aria-live', 'polite');
      log.setAttribute('aria-relevant', 'additions');
      const form = el('form', 'cg-chat-form');
      input = el('input', 'cg-chat-input');
      input.type = 'text';
      input.placeholder = t('chatPlaceholder');
      input.setAttribute('aria-label', t('chatPlaceholder'));
      input.addEventListener('input', () => (submit!.disabled = store.busy || input!.value.trim() === ''));
      submit = el('button', 'btn', t('chatSend'));
      submit.type = 'submit';
      submit.disabled = true;
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        void send();
      });
      form.append(input, submit);
      panel.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        ev.stopPropagation();
        shut(true);
      });
      panel.append(head, log, form);
      layer.append(panel);
      store.listeners.add(draw);
      stopStore = () => void store.listeners.delete(draw);
      button.setAttribute('aria-expanded', 'true');
      draw();
      input.focus();
    };

    function shut(focus: boolean): void {
      stopStore?.();
      stopStore = null;
      panel?.remove();
      panel = log = submit = input = null;
      button.setAttribute('aria-expanded', 'false');
      if (focus) button.focus();
    }

    button.addEventListener('click', () => (panel ? shut(true) : open()));

    return {
      update() {
        // The option went: the button and the panel go with it. The conversation stays with the engine.
        if (!chat()) {
          shut(false);
          button.hidden = true;
        } else button.hidden = false;
      },
      methods: {
        openChat: () => void open(),
        closeChat: () => shut(false),
      },
      dispose: () => shut(false),
    };
  },
};
export default part;
