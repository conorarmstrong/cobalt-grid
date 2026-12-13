import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createGridTools, type GridEngine } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { Translate } from './locale.js';
import { VoiceButton } from './aiPart.js';
import type { ChatMessage, ChatOptions, ChatToolCall } from './chatTypes.js';

const DEFAULT_PROMPT =
  'You help a person work with a data grid. Use the tools to filter, sort, group, select, summarise or chart the rows. ' +
  'Use only the column keys in the schema. Say briefly what you did. If a tool refuses, say why and try something else. ' +
  'Never ask for anything outside the grid.';

/** The most messages kept in the conversation sent to the model, not counting the system message */
const KEEP = 40;
/** The most tool calls honoured from one reply */
const MAX_CALLS = 8;

interface Entry {
  id: number;
  kind: 'user' | 'assistant' | 'tool' | 'error';
  text: string;
  ok?: boolean;
  undo?: () => void;
  undone?: boolean;
}

/**
 * The conversation of a grid, kept outside the panel so it outlives a switch to another side-bar tab. It goes with the
 * engine.
 */
interface ChatStore {
  entries: Entry[];
  convo: ChatMessage[];
  seq: number;
  busy: boolean;
  listeners: Set<() => void>;
}
const stores = new WeakMap<object, ChatStore>();
function storeOf(engine: object): ChatStore {
  let store = stores.get(engine);
  if (!store) stores.set(engine, (store = { entries: [], convo: [], seq: 0, busy: false, listeners: new Set() }));
  return store;
}

/**
 * The last messages to send. The window starts at a user message, so it never opens on a tool result whose call was
 * cut off. With no user message in the last `KEEP`, it starts at the latest one.
 */
export function recentMessages(convo: ChatMessage[], keep = KEEP): ChatMessage[] {
  const tail = convo.slice(-keep);
  const first = tail.findIndex((m) => m.role === 'user');
  if (first >= 0) return tail.slice(first);
  for (let i = convo.length - 1; i >= 0; i--) if (convo[i].role === 'user') return convo.slice(i);
  return tail;
}

export interface ChatPanelProps<T> {
  api: CobaltGridApi<T>;
  engine: GridEngine<T>;
  t: Translate;
  chat: ChatOptions;
  voice?: { lang?: string } | null;
  sampleRows?: number;
}

/** The chat: your model asks, the grid's tools answer, and every step can be undone and is logged. */
export default function ChatPanel<T>({ api, engine, t, chat, voice, sampleRows }: ChatPanelProps<T>) {
  const store = storeOf(engine);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    store.listeners.add(redraw);
    return () => void store.listeners.delete(redraw);
  }, [store]);
  const notify = () => store.listeners.forEach((l) => l());
  const { entries, busy } = store;
  const [input, setInput] = useState('');
  const live = useRef({ api, chat });
  live.current = { api, chat };
  const tools = useMemo(
    () =>
      createGridTools(engine, {
        actorLabel: chat.actorLabel,
        audit: api.audit,
        allow: chat.allow,
        maxSelect: chat.maxSelect,
        sampleRows,
        createChart: (spec) => {
          const made = live.current.api.createChart({ ...spec });
          return () => void live.current.api.removeChart(made.id ?? '');
        },
      }),
    // The options that shape the tools. `onAsk` is read when a question is sent.
    [engine, api.audit, chat.actorLabel, chat.allow, chat.maxSelect, sampleRows]
  );

  const add = (e: Omit<Entry, 'id'>) => {
    store.entries = [...store.entries, { ...e, id: ++store.seq }];
    notify();
  };

  const system = (): ChatMessage => {
    const schema = tools.schema();
    return { role: 'system', content: `${chat.systemPrompt ?? DEFAULT_PROMPT}\n\nGrid schema:\n${JSON.stringify(schema)}` };
  };

  const send = async () => {
    const text = input.trim();
    if (text === '' || busy) return;
    setInput('');
    store.busy = true;
    add({ kind: 'user', text });
    store.convo.push({ role: 'user', content: text });
    const rounds = Math.max(1, chat.maxToolRounds ?? 4);
    try {
      for (let round = 0; round < rounds; round++) {
        const reply = await live.current.chat.onAsk([system(), ...recentMessages(store.convo)], tools.definitions);
        const calls: ChatToolCall[] = (reply.toolCalls ?? []).slice(0, MAX_CALLS).map((c, i) => ({ id: c.id ?? `call-${round}-${i}`, name: c.name, arguments: c.arguments }));
        if (reply.content) add({ kind: 'assistant', text: reply.content });
        store.convo.push({ role: 'assistant', content: reply.content ?? '', ...(calls.length > 0 ? { toolCalls: calls } : {}) });
        if (calls.length === 0) break;
        for (const call of calls) {
          const result = tools.run(call);
          add({ kind: 'tool', text: result.message, ok: result.ok, undo: result.undo });
          store.convo.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ ok: result.ok, message: result.message, data: result.data }) });
        }
      }
    } catch (e) {
      add({ kind: 'error', text: t('chatError', { message: e instanceof Error ? e.message : String(e) }) });
    } finally {
      store.busy = false;
      notify();
    }
  };

  const undo = (entry: Entry) => {
    entry.undo?.();
    api.audit.record({ actor: 'user', action: 'undo', summary: `Undid: ${entry.text}`, changes: [] });
    store.entries = store.entries.map((e) => (e.id === entry.id ? { ...e, undone: true } : e));
    notify();
  };

  return (
    <div className="cg-chat">
      <div className="cg-chat-log" role="log" aria-live="polite" aria-relevant="additions">
        {entries.length === 0 && <p className="cg-chat-empty">{t('chatEmpty')}</p>}
        {entries.map((e) => (
          <div key={e.id} className={`cg-chat-msg cg-chat-${e.kind}${e.ok === false ? ' cg-chat-refused' : ''}`} role={e.kind === 'error' ? 'alert' : undefined}>
            {e.kind !== 'error' && <strong className="cg-chat-who">{e.kind === 'user' ? t('chatYou') : t('chatAssistant')}</strong>}
            <span className="cg-chat-text">{e.text}</span>
            {e.undo && !e.undone && (
              <button type="button" className="cg-btn" onClick={() => undo(e)}>
                {t('chatUndo')}
              </button>
            )}
          </div>
        ))}
        {busy && (
          <div className="cg-chat-msg cg-chat-pending" role="status">
            {t('chatThinking')}
          </div>
        )}
      </div>
      <form
        className="cg-chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input type="text" className="cg-chat-input" value={input} placeholder={t('chatPlaceholder')} aria-label={t('chatPlaceholder')} onChange={(e) => setInput(e.target.value)} />
        {voice && <VoiceButton t={t} lang={voice.lang} onText={(heard) => setInput(heard)} />}
        <button type="submit" className="cg-btn cg-btn-primary" disabled={busy || input.trim() === ''}>
          {t('chatSend')}
        </button>
      </form>
    </div>
  );
}
