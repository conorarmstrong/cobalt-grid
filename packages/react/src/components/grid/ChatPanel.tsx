import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createGridTools, type GridEngine } from '@cobalt-grid/core';
import { askChat, chatStoreOf, recentMessages, undoChat, type ChatEntry } from '@cobalt-grid/core/internal/lazy';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { Translate } from './locale.js';
import { VoiceButton } from './aiPart.js';
import type { ChatOptions } from './chatTypes.js';

export { recentMessages };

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
  const store = chatStoreOf(engine);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    store.listeners.add(redraw);
    return () => void store.listeners.delete(redraw);
  }, [store]);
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

  const send = async () => {
    const text = input.trim();
    if (text === '' || busy) return;
    setInput('');
    await askChat(store, text, { chat: () => live.current.chat, tools, errorText: (message) => t('chatError', { message }) });
  };

  const undo = (entry: ChatEntry) => undoChat(store, entry, api.audit);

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
