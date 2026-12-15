import { applyNaturalLanguageFilter, type NaturalLanguageFilterHook, type NaturalLanguageFilterResult } from '@cobalt-grid/core';
import type { ElementPart } from './host.js';
import { tx } from './strings.js';

// Voice input and the plain-language filter box. Voice uses the browser's own speech recognition: the grid makes no request of its own, and
// the browser may send the audio to its speech service. The filter box runs `applyNaturalLanguageFilter` from core, which checks whatever
// your model answers before anything is applied, and answers with the English parser when the model fails.

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

const speechRecognition = (): RecognitionCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const CSS = `
.cg-ask{display:flex;align-items:center;gap:6px}
.cg-ask-input{min-width:0;width:220px;height:28px;padding:0 8px;font:inherit;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:var(--cg-radius-sm)}
.cg-ask-note{font-size:12px;color:var(--cg-text-muted)}
.cg-voice-on{color:var(--cg-accent);outline:2px solid currentColor;outline-offset:-2px}
.cg-editor-voice{position:absolute;inset-inline-end:2px;top:50%;transform:translateY(-50%);z-index:36}
`;

const MIC = 'M8 2a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0V4a2 2 0 0 0-2-2zM4 7.5a4 4 0 0 0 8 0M8 11.5V14M5.5 14h5';

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const t = (k: Parameters<typeof tx>[1], v?: Record<string, string | number>) => tx(cx, k, v);
    const voiceOn = () => Boolean(cx.prop('enableVoiceInput')) || cx.el.hasAttribute('enable-voice-input');
    const lang = () => {
      const v = cx.prop<boolean | { lang?: string }>('enableVoiceInput');
      return (typeof v === 'object' ? v.lang : undefined) ?? (document.documentElement.lang || '');
    };
    const stops = new Set<() => void>();

    /** A microphone button. `onText` gets the words heard so far. */
    const mic = (onText: (text: string) => void, onStart?: () => void, keepFocus = false): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn cg-voice';
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('width', '14');
      icon.setAttribute('height', '14');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke', 'currentColor');
      icon.setAttribute('stroke-width', '1.5');
      icon.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', MIC);
      icon.append(path);
      b.append(icon);
      const Ctor = speechRecognition();
      if (!Ctor) {
        b.disabled = true;
        b.title = t('voiceUnavailable');
        b.setAttribute('aria-label', t('voiceUnavailable'));
        return b;
      }
      if (keepFocus) {
        b.tabIndex = -1;
        b.addEventListener('mousedown', (e) => e.preventDefault());
      }
      const status = document.createElement('span');
      status.className = 'sr-only';
      status.setAttribute('role', 'status');
      let rec: Recognition | null = null;
      const set = (on: boolean) => {
        b.classList.toggle('cg-voice-on', on);
        b.setAttribute('aria-pressed', String(on));
        const label = t(on ? 'voiceStop' : 'voiceStart');
        b.title = label;
        b.setAttribute('aria-label', label);
        status.textContent = on ? t('voiceListening') : '';
      };
      set(false);
      const end = () => {
        rec = null;
        set(false);
      };
      stops.add(() => rec?.abort());
      b.addEventListener('click', () => {
        if (rec) return rec.stop();
        const r = new Ctor();
        r.lang = lang();
        r.continuous = false;
        r.interimResults = true;
        r.onresult = (e) => {
          let text = '';
          for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]?.transcript ?? '';
          onText(text.trim());
        };
        r.onend = end;
        r.onerror = end;
        rec = r;
        set(true);
        onStart?.();
        try {
          r.start();
        } catch {
          end();
        }
      });
      b.append(status);
      return b;
    };

    // ---- the plain-language filter box, at the end of the toolbar
    let ask: HTMLElement | null = null;
    let last: NaturalLanguageFilterResult | null = null;
    const drawAsk = () => {
      const hook = cx.prop<NaturalLanguageFilterHook | true>('naturalLanguageFilter');
      ask?.remove();
      ask = null;
      if (!hook) return;
      ask = cx.slot('toolbar');
      ask.className = 'cg-ask';
      ask.setAttribute('role', 'search');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cg-ask-input';
      input.placeholder = t('askPlaceholder');
      input.setAttribute('aria-label', t('askLabel'));
      const run = document.createElement('button');
      run.type = 'submit';
      run.className = 'btn';
      run.textContent = t('askRun');
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'btn';
      undo.textContent = t('chatUndo');
      undo.hidden = true;
      undo.addEventListener('click', () => {
        last?.undo();
        last = null;
        undo.hidden = true;
        note.textContent = '';
        chips.replaceChildren();
      });
      const chips = document.createElement('span');
      chips.className = 'cg-ask-chips';
      // The note says the same to a screen reader
      chips.setAttribute('aria-hidden', 'true');
      const note = document.createElement('span');
      note.className = 'cg-ask-note';
      note.setAttribute('role', 'status');
      note.setAttribute('aria-live', 'polite');
      const form = document.createElement('form');
      form.className = 'cg-ask';
      let busy = false;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (busy || input.value.trim() === '') return;
        busy = true;
        run.disabled = true;
        note.textContent = t('askWorking');
        const aiSampleRows = cx.prop<number>('aiSampleRows');
        applyNaturalLanguageFilter(cx.engine, input.value, { ask: hook === true ? undefined : hook, sampleRows: aiSampleRows, timeoutMs: cx.prop<number>('aiTimeoutMs') }).then(
          (r) => r,
          (err): NaturalLanguageFilterResult => ({ ok: false, source: 'none', filters: [], rejected: [], summary: err instanceof Error ? err.message : String(err), chips: [], undo: () => undefined } as unknown as NaturalLanguageFilterResult)
        ).then((r) => {
          busy = false;
          run.disabled = false;
          last = r.ok ? r : null;
          undo.hidden = !last;
          note.textContent = r.ok ? t('askApplied', { summary: r.summary }) : t('askFailed', { message: r.summary });
          chips.replaceChildren(
            ...(r.ok ? r.chips : []).map((text) => {
              const chip = document.createElement('span');
              chip.className = 'cg-ask-chip';
              chip.textContent = text;
              return chip;
            })
          );
        });
      });
      form.append(input);
      if (voiceOn()) form.append(mic((heard) => (input.value = heard)));
      form.append(run, undo, chips, note);
      ask.append(form);
    };

    // ---- the microphone in the search box, and beside the editor of a cell
    let searchMic: HTMLElement | null = null;
    let editMic: HTMLElement | null = null;
    let editBase = '';
    const drawVoice = () => {
      const search = cx.root.querySelector<HTMLInputElement>('.toolbar input[type=search]');
      if (voiceOn() && search && !searchMic) {
        searchMic = mic((heard) => {
          search.value = heard;
          search.dispatchEvent(new Event('input', { bubbles: true }));
        });
        search.after(searchMic);
      } else if (!voiceOn() && searchMic) {
        searchMic.remove();
        searchMic = null;
      }
      const field = voiceOn() ? cx.root.querySelector<HTMLInputElement>('.cg-cell-active input.cg-cell-editor, .cg-cell-active input.cell-input') : null;
      if (editMic && (!field || editMic.parentElement !== field.parentElement)) {
        editMic.remove();
        editMic = null;
      }
      if (field && !editMic && field.type !== 'checkbox') {
        const box = document.createElement('span');
        box.className = 'cg-editor-voice';
        box.append(
          mic(
            (heard) => {
              const lead = editBase === '' || /\s$/.test(editBase) ? editBase : `${editBase} `;
              field.value = `${lead}${heard}`;
              field.dispatchEvent(new Event('input', { bubbles: true }));
            },
            () => (editBase = field.value),
            true
          )
        );
        field.parentElement?.append(box);
        editMic = box;
      }
    };

    drawAsk();
    drawVoice();
    return {
      update(name) {
        if (name === 'naturalLanguageFilter' || name === 'aiSampleRows' || name === 'aiTimeoutMs' || name === 'enableVoiceInput' || name === 'enable-voice-input') drawAsk();
        drawVoice();
      },
      render: drawVoice,
      dispose() {
        for (const stop of stops) stop();
        stops.clear();
        searchMic?.remove();
        editMic?.remove();
      },
    };
  },
};
export default part;
