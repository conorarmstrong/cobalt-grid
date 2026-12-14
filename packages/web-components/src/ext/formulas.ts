import { drawnScale, formulasPart } from '@cobalt-grid/core/internal';
import {
  callContext,
  editRefText,
  findEditRefs,
  pointInto,
  pointSlot,
  previewValueText,
  signatureArg,
  signatureText,
  suggestNames,
} from '@cobalt-grid/core/internal/formula-edit';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { ElementPart, PartCx } from './host.js';
import type { ElementValidateFormulaParams } from './types.js';
import { tx } from './strings.js';

// Formulas in the element: names for ranges, a check of typed formulas, and help while one is typed. The help is a list of function and range
// names, the arguments of the function the caret is in, the result of the formula, boxes round the cells it names, and a click or drag on
// a cell to put it in the formula. The reading of the text is `@cobalt-grid/core/internal/formula-edit`, which the React grid uses too.

type Data = Record<string, unknown>;

const CSS = `
.cg-formula-help{position:absolute;z-index:9100;pointer-events:auto;max-width:min(420px,calc(100% - 16px));font-size:12px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:8px;box-shadow:var(--cg-shadow);padding:4px 0}
.cg-formula-list{list-style:none;margin:0;padding:0}
.cg-formula-option{padding:3px 12px;cursor:pointer}
.cg-formula-option[aria-selected=true]{background:var(--cg-accent-soft)}
.cg-formula-hint{display:flex;flex-direction:column;gap:2px;padding:3px 12px;color:var(--cg-text-muted)}
.cg-formula-hint strong{color:var(--cg-text)}
.cg-formula-preview{color:var(--cg-text);font-variant-numeric:tabular-nums}
.cg-formula-preview-error{color:var(--cg-danger)}
.cg-formula-mirror{white-space:pre-wrap;font-family:var(--cg-font-mono,monospace)}
.cg-formula-ref{border-bottom:2px solid var(--cg-ref)}
.cg-ref-layer{position:absolute;inset:0;pointer-events:none;z-index:9050}
.cg-ref-box{position:absolute;box-sizing:border-box;border:2px solid var(--cg-ref);background:color-mix(in srgb,var(--cg-ref) 10%,transparent)}
.fbar .cg-formula-preview{align-self:center;margin-inline:8px;font-size:12px;white-space:nowrap}
`;

const refColour = (n: number) => `var(--cg-ref-${n + 1}, ${['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#db2777', '#0d9488'][n % 6]})`;

const part: ElementPart<Data> = {
  install(cx) {
    const t = (key: Parameters<typeof tx>[1], vars?: Record<string, string | number>) => tx(cx as unknown as PartCx, key, vars);
    const prop = <V>(n: string) => cx.prop<V>(n);
    const helpOn = () => Boolean(prop('formulaHelp'));
    const validator = () => prop<(p: ElementValidateFormulaParams<Data>) => string | false | null | void>('validateFormula');
    const checksOn = () => helpOn() || validator() !== undefined;
    const sheet = () => cx.sheet();
    formulasPart.request();

    // ---- names for ranges
    let namesSeen: unknown;
    const names = (): Record<string, string> | undefined => prop<Record<string, string>>('namedRanges') || undefined;
    const applyNames = () => {
      const now = names();
      if (now === namesSeen) return;
      namesSeen = now;
      sheet().setNames(now);
      // The results that use a name are worked out again
      cx.engine.invalidateCaches();
    };
    applyNames();

    // ---- the check of a typed formula
    const say = (detail: string) => t('formulaProblem', { detail }).trim();
    const check = (text: string, row: GridRow<Data>, col: ColumnDef<Data>): string | null => {
      if (!checksOn()) return null;
      if (helpOn()) {
        const read = sheet().probe(text, row, col, false);
        if (!read.ok) return say(read.message);
      }
      let answer: string | false | null | void;
      try {
        answer = validator()?.({ formula: text, row, column: col });
      } catch {
        // A check that throws cannot be trusted to have allowed this
        answer = false;
      }
      return answer === false || answer === '' ? say('') : typeof answer === 'string' ? answer : null;
    };
    let hooked: ReturnType<PartCx['edit']> = null;
    const hook = () => {
      const edit = cx.edit();
      if (!edit || edit === hooked) return;
      hooked = edit;
      edit.hooks.validate = (text, row, col) => check(text, row as GridRow<Data>, col as ColumnDef<Data>);
    };
    hook();

    // ---- help while a formula is typed
    cx.css(CSS);
    const layer = cx.slot('popups');
    const box = document.createElement('div');
    box.className = 'cg-formula-help';
    box.hidden = true;
    box.addEventListener('mousedown', (e) => e.preventDefault());
    const refs = document.createElement('div');
    refs.className = 'cg-ref-layer';
    refs.setAttribute('aria-hidden', 'true');
    layer.append(refs, box);

    let input: HTMLInputElement | null = null;
    let index = 0;
    let chose = false;
    let dismissed = '';
    let items: Array<{ name: string; fn: boolean }> = [];
    let ctxNow = callContext('', 0);
    let id = 0;

    const isEditor = (el: EventTarget | null): el is HTMLInputElement =>
      el instanceof HTMLInputElement && el.type === 'text' && (el.classList.contains('cg-cell-editor') || el.closest('.fbar') !== null);
    const target = (): { row: GridRow<Data> | undefined; col: ColumnDef<Data> | undefined } => {
      const s = cx.engine.getState();
      const at = input?.closest('.fbar') ? s.activeCell : s.editingCell;
      return { row: at ? (s.visibleRows[at.rowIndex] as GridRow<Data>) : undefined, col: at ? (s.visibleColumns[at.colIndex] as ColumnDef<Data>) : undefined };
    };
    const functions = (): string[] => sheet().engine?.getRegisteredFunctions() ?? Object.keys(formulasPart.get()?.BUILTIN_FORMULA_FUNCTIONS ?? {});

    const accept = (item: { name: string; fn: boolean }) => {
      if (!input) return;
      const tail = item.fn ? '(' : '';
      const text = input.value;
      const next = text.slice(0, ctxNow.prefixStart) + item.name + tail + text.slice(input.selectionEnd ?? text.length);
      const at = ctxNow.prefixStart + item.name.length + tail.length;
      write(next, at, at);
    };
    /** Puts text in the editor as typing would, so the editor knows it changed */
    const write = (text: string, start: number, end: number) => {
      if (!input) return;
      input.value = text;
      input.setSelectionRange(start, end);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const place = () => {
      if (!input) return;
      const base = layer.getBoundingClientRect();
      const r = input.getBoundingClientRect();
      const rtl = cx.ctx.isRtl();
      box.style.top = `${r.bottom - base.top + 2}px`;
      if (rtl) {
        box.style.left = '';
        box.style.right = `${base.right - r.right}px`;
      } else {
        box.style.right = '';
        box.style.left = `${r.left - base.left}px`;
      }
    };

    const preview = (): HTMLElement | null => {
      if (!input) return null;
      const { row, col } = target();
      const result = row && col && col.formulas !== false ? sheet().probe(input.value, row, col, true) : null;
      if (!result) return null;
      const span = document.createElement('span');
      span.setAttribute('role', 'status');
      if (!result.ok) {
        span.className = 'cg-formula-preview cg-formula-preview-error';
        span.textContent = result.message;
        return span;
      }
      const shown = previewValueText(result.value);
      if ((shown === '' && result.value !== '') || typeof result.value === 'symbol') return null;
      span.className = 'cg-formula-preview';
      span.setAttribute('aria-label', t('formulaPreviewLabel'));
      span.textContent = `= ${shown}`;
      return span;
    };

    const drawRefs = () => {
      refs.replaceChildren();
      const text = input?.value ?? '';
      if (!input || !text.startsWith('=')) return;
      const base = layer.getBoundingClientRect();
      const scale = drawnScale(layer);
      for (const r of findEditRefs(text)) {
        const rows = [...cx.root.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]')].filter((el) => Number(el.dataset.ri) >= r.r0 && Number(el.dataset.ri) <= r.r1);
        if (rows.length === 0) continue;
        const cells = [...rows[0].querySelectorAll<HTMLElement>('[data-ci]')].filter((c) => Number(c.dataset.ci) >= r.c0 && Number(c.dataset.ci) <= r.c1);
        if (cells.length === 0) continue;
        const a = cells[0].getBoundingClientRect();
        const b = cells[cells.length - 1].getBoundingClientRect();
        const top = rows[0].getBoundingClientRect().top;
        const bottom = rows[rows.length - 1].getBoundingClientRect().bottom;
        const left = Math.min(a.left, b.left);
        const right = Math.max(a.right, b.right);
        const el = document.createElement('span');
        el.className = 'cg-ref-box';
        el.style.setProperty('--cg-ref', refColour(r.colour));
        Object.assign(el.style, { left: `${(left - base.left) / scale}px`, top: `${(top - base.top) / scale}px`, width: `${(right - left) / scale}px`, height: `${(bottom - top) / scale}px` });
        refs.append(el);
      }
    };

    const draw = () => {
      const text = input?.value ?? '';
      const on = Boolean(input) && helpOn() && text.startsWith('=');
      if (!on || !input) {
        box.hidden = true;
        box.replaceChildren();
        refs.replaceChildren();
        if (input) clearAria(input);
        return;
      }
      const caret = input.selectionEnd ?? text.length;
      ctxNow = callContext(text, caret);
      const fns = functions();
      items = dismissed === text ? [] : [...suggestNames(ctxNow.prefix, Object.keys(names() ?? {}), 8).map((n) => ({ name: n, fn: false })), ...suggestNames(ctxNow.prefix, fns, 8).map((n) => ({ name: n, fn: true }))].slice(0, 8);
      if (index >= items.length) index = 0;
      const open = items.length > 0;
      box.hidden = false;
      const parts: Node[] = [];
      if (open) {
        const ul = document.createElement('ul');
        ul.className = 'cg-formula-list';
        ul.id = `cg-fl-${id}`;
        ul.setAttribute('role', 'listbox');
        ul.setAttribute('aria-label', t('formulaSuggestions'));
        items.forEach((item, i) => {
          const li = document.createElement('li');
          li.id = `cg-fl-${id}-o${i}`;
          li.className = 'cg-formula-option';
          li.setAttribute('role', 'option');
          li.setAttribute('aria-selected', String(i === index));
          li.textContent = item.name;
          li.addEventListener('click', () => accept(item));
          ul.append(li);
        });
        parts.push(ul);
      }
      const hint = document.createElement('div');
      hint.className = 'cg-formula-hint';
      hint.id = `cg-fl-${id}-hint`;
      const result = preview();
      if (result) hint.append(result);
      const sig = ctxNow.fn ? signatureText(ctxNow.fn) : null;
      if (sig && ctxNow.fn) {
        const marked = signatureArg(ctxNow.fn, ctxNow.arg);
        const line = document.createElement('span');
        line.append(`${ctxNow.fn}(`);
        sig.slice(sig.indexOf('(') + 1, -1).split(', ').filter(Boolean).forEach((p, i) => {
          if (i > 0) line.append(', ');
          if (i === marked) {
            const strong = document.createElement('strong');
            strong.textContent = p;
            line.append(strong);
          } else line.append(p);
        });
        line.append(')');
        hint.append(line);
      }
      const found = findEditRefs(text);
      if (found.length > 0) {
        const mirror = document.createElement('span');
        mirror.className = 'cg-formula-mirror';
        mirror.setAttribute('aria-hidden', 'true');
        let at = 0;
        for (const r of found) {
          mirror.append(text.slice(at, r.start));
          const span = document.createElement('span');
          span.className = 'cg-formula-ref';
          span.style.setProperty('--cg-ref', refColour(r.colour));
          span.textContent = text.slice(r.start, r.end);
          mirror.append(span);
          at = r.end;
        }
        mirror.append(text.slice(at));
        hint.append(mirror);
      }
      parts.push(hint);
      box.replaceChildren(...parts);
      // The editor is a combobox while the list is open
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-expanded', String(open));
      input.setAttribute('aria-describedby', `cg-fl-${id}-hint`);
      if (open) {
        input.setAttribute('aria-controls', `cg-fl-${id}`);
        input.setAttribute('aria-activedescendant', `cg-fl-${id}-o${index}`);
      } else {
        input.removeAttribute('aria-controls');
        input.removeAttribute('aria-activedescendant');
      }
      place();
      drawRefs();
    };
    function clearAria(el: HTMLInputElement) {
      for (const a of ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-describedby']) el.removeAttribute(a);
    }

    const attach = (el: HTMLInputElement | null) => {
      if (el === input) return;
      if (input) clearAria(input);
      input = el;
      index = 0;
      chose = false;
      dismissed = '';
      id++;
      draw();
    };
    const onFocusIn = (e: Event) => {
      const el = e.composedPath()[0];
      if (isEditor(el)) attach(el);
    };
    const onFocusOut = (e: Event) => {
      if (e.composedPath()[0] === input) queueMicrotask(() => input && !input.isConnected && attach(null));
      // The editor goes when it loses focus, and the box with it
      const el = input;
      setTimeout(() => {
        if (el === input && cx.root.activeElement !== el) attach(null);
      }, 0);
    };
    const onChange = (e: Event) => {
      if (e.composedPath()[0] === input) {
        dismissed = '';
        draw();
      }
    };
    const onCaret = (e: Event) => {
      if (e.composedPath()[0] === input) draw();
    };
    cx.root.addEventListener('focusin', onFocusIn);
    cx.root.addEventListener('focusout', onFocusOut);
    cx.root.addEventListener('input', onChange);
    for (const name of ['keyup', 'click', 'select']) cx.root.addEventListener(name, onCaret);
    // An editor that was open when the part loaded
    const active = cx.root.activeElement;
    if (isEditor(active)) attach(active);

    // Keys of the list come before the editor's own
    cx.key((e) => {
      if (!input || box.hidden || items.length === 0 || e.altKey || e.ctrlKey || e.metaKey || e.composedPath()[0] !== input) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        index = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        chose = true;
        draw();
        return true;
      }
      const typed = ctxNow.prefix.toLowerCase();
      const whole = items.some((it) => it.name.toLowerCase() === typed);
      if (((e.key === 'Enter' && (chose || !whole)) || e.key === 'Tab') && !e.shiftKey) {
        accept(items[index]);
        chose = false;
        return true;
      }
      if (e.key === 'Escape') {
        dismissed = input.value;
        draw();
        return true;
      }
      return false;
    });

    // A click or drag on a cell puts it in the formula
    const onDown = (e: Event) => {
      const ev = e as MouseEvent;
      const el = input;
      if (!el || ev.button !== 0 || !helpOn() || !el.classList.contains('cg-cell-editor') || !el.value.startsWith('=')) return;
      const t0 = ev.composedPath()[0];
      const cell = t0 instanceof Element ? t0.closest<HTMLElement>('[data-ci]') : null;
      const row = cell?.closest<HTMLElement>('[data-ri]');
      if (!cell || !row || !cx.root.contains(cell) || cell.contains(el)) return;
      const slot = pointSlot(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
      if (!slot) return;
      ev.preventDefault();
      ev.stopPropagation();
      const [ri, ci] = [Number(row.dataset.ri), Number(cell.dataset.ci)];
      let at = pointInto(el.value, slot, editRefText(ri, ci));
      write(at.text, at.start, at.end);
      const move = (m: Event) => {
        const over = (m as MouseEvent).composedPath()[0];
        const c = over instanceof Element ? over.closest<HTMLElement>('[data-ci]') : null;
        const r = c?.closest<HTMLElement>('[data-ri]');
        if (!c || !r || !cx.root.contains(c)) return;
        const next = pointInto(at.text, { start: at.start, end: at.end }, editRefText(ri, ci, Number(r.dataset.ri), Number(c.dataset.ci)));
        if (next.text === at.text) return;
        at = next;
        write(at.text, at.start, at.end);
      };
      const stop = () => {
        window.removeEventListener('mouseover', move);
        window.removeEventListener('mouseup', stop);
        // The caret ends up after the reference, ready for the next operator
        write(at.text, at.end, at.end);
        el.focus({ preventScroll: true });
      };
      window.addEventListener('mouseover', move);
      window.addEventListener('mouseup', stop);
    };
    cx.root.addEventListener('mousedown', onDown, true);

    // The help follows the grid as it scrolls
    const viewport = cx.root.querySelector('.cg-viewport');
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => input && draw());
    };
    viewport?.addEventListener('scroll', again, { passive: true });

    // Formulas arriving makes the preview and the function names available
    const unsubscribe = formulasPart.subscribe(() => input && draw());

    return {
      update(name) {
        if (name === 'namedRanges') applyNames();
        hook();
        draw();
      },
      render() {
        hook();
        applyNames();
        if (input && !input.isConnected) attach(null);
        else again();
      },
      dispose() {
        cancelAnimationFrame(frame);
        unsubscribe();
        cx.root.removeEventListener('focusin', onFocusIn);
        cx.root.removeEventListener('focusout', onFocusOut);
        cx.root.removeEventListener('input', onChange);
        for (const name of ['keyup', 'click', 'select']) cx.root.removeEventListener(name, onCaret);
        cx.root.removeEventListener('mousedown', onDown, true);
        viewport?.removeEventListener('scroll', again);
        if (input) clearAria(input);
        if (hooked) delete hooked.hooks.validate;
        if (namesSeen !== undefined) sheet().setNames(undefined);
      },
    };
  },
};

export default part;
