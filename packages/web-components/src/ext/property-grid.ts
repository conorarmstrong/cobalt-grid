import { propertyDraft, propertyLines, propertyOption, propertyText, readPath, readPropertyDraft, writePath, type PropertyLine } from '@cobalt-grid/core/internal/lazy';
import '../locale-late.js';
import type { ElementPart } from './host.js';
import type { ElementPropertyGrid } from './types.js';

// The property grid: one object as rows of names and values, grouped under headings that open and close, with an editor for each value by
// its type. It takes the place of the grid's rows and its tool bars, and the element's theme, direction, language, height, `hide-header` and
// `read-only` apply to it. The rows, the editors' reading of text and the headings are the React property grid's, from
// `@cobalt-grid/core/internal/lazy`.

const CSS = `
.wrap.cg-prop-mode>.toolbar,.wrap.cg-prop-mode>.gridbox,.wrap.cg-prop-mode>.pager,.wrap.cg-prop-mode>.status,.wrap.cg-prop-mode>.cg-footer-slot{display:none}
.wrap.cg-prop-mode>.cg-side-row{display:none!important}
.cg-props{flex:1;min-height:0;overflow:auto;background:var(--cg-bg);--cg-props-name:220px}
.cg-props-head,.cg-props-row{display:grid;grid-template-columns:var(--cg-props-name) minmax(0,1fr);align-items:stretch;min-height:32px;border-bottom:1px solid var(--cg-border)}
.cg-props-head{position:sticky;top:0;z-index:1;background:var(--cg-header-bg);font-weight:600}
.cg-props-hc,.cg-props-name,.cg-props-value{display:flex;align-items:center;min-width:0;padding:0 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-props-name{opacity:.85;border-inline-end:1px solid var(--cg-border)}
.cg-props-value{cursor:default}
.cg-props-value:focus-visible,.cg-props-category:focus-visible{outline:2px solid var(--cg-accent);outline-offset:-2px}
.cg-props-row:hover{background:var(--cg-row-hover)}
.cg-props-cat{display:block}
.cg-props-category{display:flex;align-items:center;gap:6px;width:100%;height:100%;min-height:32px;padding:0 10px;background:var(--cg-header-bg);border:0;color:inherit;font:inherit;font-weight:600;text-align:start;cursor:pointer}
.cg-props-edit{width:100%;height:100%;min-height:30px;box-sizing:border-box;font:inherit;color:inherit;background:var(--cg-bg);border:1px solid var(--cg-accent);padding:0 6px}
textarea.cg-props-edit{min-height:72px;padding:4px 6px}
.cg-props-edit[aria-invalid=true]{border-color:var(--cg-danger)}
.cg-props-swatch{display:inline-block;width:12px;height:12px;margin-inline-end:6px;border:1px solid var(--cg-border-strong);border-radius:2px}
`;

type Rec = Record<string, unknown>;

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
    const wrap = cx.root.querySelector<HTMLElement>('.wrap')!;
    const gridbox = cx.root.querySelector<HTMLElement>('.gridbox')!;
    const box = el('div', 'cg-props');
    box.setAttribute('role', 'grid');
    box.setAttribute('aria-colcount', '2');
    // The box is in the grid while the property holds an object, and the grid's own rows show otherwise
    const show = (on: boolean): void => {
      if (on === box.isConnected) return;
      // The side bar, when on, puts the rows in a row of its own: the box goes before that
      if (on) wrap.insertBefore(box, gridbox.parentElement === wrap ? gridbox : gridbox.parentElement);
      else box.remove();
      wrap.classList.toggle('cg-prop-mode', on);
    };

    const options = () => cx.prop<ElementPropertyGrid>('propertyGrid');
    let source: Rec | undefined;
    let current: Rec = {};
    let shut = new Set<string>();
    let shutFrom = '';
    let seen = '';
    // The key of the property being edited, and the one that holds the keyboard place
    let editing: string | null = null;
    let place: string | null = null;

    const readOnly = () => Boolean(options()?.readOnly) || cx.el.hasAttribute('read-only');
    const lines = (): PropertyLine[] => propertyLines(current, options()?.schema, shut, readOnly());
    const quote = (s: string) => s.replace(/["\\]/g, '\\$&');
    const cellOf = (id: string): HTMLElement | null => box.querySelector<HTMLElement>(`[data-line="${quote(id)}"]`);
    /** The things the keyboard moves between, in order */
    const stops = (): HTMLElement[] => [...box.querySelectorAll<HTMLElement>('[data-line]')];

    const focus = (id: string): void => {
      place = id;
      for (const s of stops()) s.tabIndex = s.dataset.line === id ? 0 : -1;
      cellOf(id)?.focus();
    };

    const emit = (key: string, value: unknown, previous: unknown): void => {
      cx.emit('cobalt-property-change', { object: current, key, value, previous });
    };

    /** Saves a value: one copy of the object with the change, and the event */
    const save = (line: PropertyLine, value: unknown): void => {
      const previous = readPath(current, line.key);
      current = writePath(current, line.key, value);
      editing = null;
      draw();
      emit(line.key, value, previous);
    };

    const edit = (line: PropertyLine): void => {
      if (line.category || line.readOnly || editing === line.key) return;
      if (line.type === 'boolean') return save(line, !line.value), focus(line.id);
      editing = line.key;
      draw();
      const cell = cellOf(line.id);
      const field = cell?.querySelector<HTMLElement>('.cg-props-edit');
      field?.focus();
    };

    const move = (id: string, step: number | 'first' | 'last'): void => {
      const all = stops();
      const at = all.findIndex((s) => s.dataset.line === id);
      const to = step === 'first' ? 0 : step === 'last' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, at + step));
      const next = all[to]?.dataset.line;
      if (next) focus(next);
    };

    /** The editor of a line, by its type. Enter and a click away save, Escape leaves. */
    const editor = (line: PropertyLine): HTMLElement => {
      const spec = line.spec!;
      const type = line.type!;
      let field: HTMLElement & { value: string };
      if (type === 'select') {
        const select = el('select', 'cg-props-edit');
        for (const o of spec.options?.map(propertyOption) ?? []) select.append(new Option(o.label, String(o.value)));
        select.value = propertyDraft(type, line.value);
        field = select;
      } else if (type === 'longText') {
        const area = el('textarea', 'cg-props-edit');
        area.value = propertyDraft(type, line.value);
        field = area;
      } else {
        const input = el('input', 'cg-props-edit');
        input.type = type === 'number' ? 'number' : type === 'date' ? 'date' : type === 'color' ? 'color' : 'text';
        const draft = propertyDraft(type, line.value);
        input.value = type === 'color' && !/^#[0-9a-f]{6}$/i.test(draft) ? '#000000' : draft;
        if (type === 'number') {
          if (spec.min !== undefined) input.min = String(spec.min);
          if (spec.max !== undefined) input.max = String(spec.max);
          if (spec.step !== undefined) input.step = String(spec.step);
        }
        field = input;
      }
      field.setAttribute('aria-label', line.name);
      let done = false;
      const finish = (action: 'save' | 'cancel', down = false, blurred = false): void => {
        if (done) return;
        if (action === 'save') {
          const r = readPropertyDraft(field.value, type, spec, line.value);
          if (!r.ok) {
            field.setAttribute('aria-invalid', 'true');
            if (r.message) field.title = r.message;
            return;
          }
          done = true;
          save(line, r.value);
        } else {
          done = true;
          editing = null;
          draw();
        }
        // Focus that left the editor goes where the user sent it, which may be the next stop or the search
        if (!blurred) focus(line.id);
        if (down) move(line.id, 1);
      };
      field.addEventListener('input', () => {
        field.removeAttribute('aria-invalid');
        field.removeAttribute('title');
      });
      field.addEventListener('blur', () => finish('save', false, true));
      field.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          finish('cancel');
        } else if (e.key === 'Enter' && !(type === 'longText' && !e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          finish('save', true);
        }
      });
      return field;
    };

    const value = (line: PropertyLine): Node => {
      const spec = line.spec!;
      const type = line.type!;
      if (type === 'boolean' && !spec.format) {
        const box = el('span', undefined, line.value ? '☑' : '☐');
        box.setAttribute('role', 'checkbox');
        box.setAttribute('aria-checked', String(Boolean(line.value)));
        if (line.readOnly) box.setAttribute('aria-readonly', 'true');
        box.setAttribute('aria-label', line.name);
        return box;
      }
      const text = propertyText(spec, type, line.value);
      const out = el('span');
      if (type === 'color' && text) {
        const sw = el('span', 'cg-props-swatch');
        sw.style.background = text;
        out.append(sw);
      }
      out.append(text);
      return out;
    };

    function draw(): void {
      const o = options();
      box.replaceChildren();
      box.style.setProperty('--cg-props-name', `${o?.nameWidth ?? 220}px`);
      const all = lines();
      let n = 1;
      if (!cx.el.hasAttribute('hide-header')) {
        const head = el('div', 'cg-props-head');
        head.setAttribute('role', 'row');
        head.setAttribute('aria-rowindex', '1');
        for (const text of [o?.nameTitle ?? t('propertyName'), o?.valueTitle ?? t('propertyValue')]) {
          const c = el('div', 'cg-props-hc', text);
          c.setAttribute('role', 'columnheader');
          head.append(c);
        }
        box.append(head);
        n++;
      }
      // The keyboard place falls back to the first stop when its line is gone
      if (!all.some((l) => l.id === place)) place = all[0]?.id ?? null;
      for (const line of all) {
        const row = el('div', 'cg-props-row');
        row.setAttribute('role', 'row');
        row.setAttribute('aria-rowindex', String(n++));
        if (line.category) {
          row.classList.add('cg-props-cat');
          const b = el('button', 'cg-props-category');
          b.type = 'button';
          b.dataset.line = line.id;
          b.tabIndex = line.id === place ? 0 : -1;
          b.setAttribute('aria-expanded', String(Boolean(line.open)));
          b.append(el('span', undefined, line.open ? '▾' : '▸'), line.name);
          b.querySelector('span')!.setAttribute('aria-hidden', 'true');
          b.addEventListener('click', () => {
            if (shut.has(line.key)) shut.delete(line.key);
            else shut.add(line.key);
            draw();
            focus(line.id);
          });
          b.addEventListener('keydown', (e) => nav(e, line));
          const cell = el('div');
          cell.setAttribute('role', 'gridcell');
          cell.setAttribute('aria-colspan', '2');
          cell.append(b);
          row.append(cell);
        } else {
          const name = el('div', 'cg-props-name', line.name);
          name.setAttribute('role', 'rowheader');
          if (line.spec?.description) name.title = line.spec.description;
          const cell = el('div', 'cg-props-value');
          cell.setAttribute('role', 'gridcell');
          cell.dataset.line = line.id;
          cell.tabIndex = line.id === place ? 0 : -1;
          if (line.readOnly) cell.setAttribute('aria-readonly', 'true');
          if (editing === line.key) cell.append(editor(line));
          else cell.append(value(line));
          cell.addEventListener('click', (e) => {
            if (e.target instanceof Element && e.target.closest('.cg-props-edit')) return;
            focus(line.id);
            edit(line);
          });
          cell.addEventListener('keydown', (e) => nav(e, line));
          row.append(name, cell);
        }
        box.append(row);
      }
    }

    function nav(e: KeyboardEvent, line: PropertyLine): void {
      if (e.target !== cellOf(line.id)) return;
      const keys: Record<string, () => void> = {
        ArrowDown: () => move(line.id, 1),
        ArrowUp: () => move(line.id, -1),
        Home: () => move(line.id, 'first'),
        End: () => move(line.id, 'last'),
        Enter: () => (line.category ? cellOf(line.id)?.click() : edit(line)),
        F2: () => edit(line),
        ' ': () => (line.category ? cellOf(line.id)?.click() : line.type === 'boolean' && edit(line)),
      };
      const act = keys[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    }

    /** Reads the property again: a new object replaces what the user has edited, and the closed headings follow the list */
    const sync = (): void => {
      const o = options();
      show(Boolean(o));
      if (!o) return;
      if (o.object !== source) {
        source = o.object;
        current = o.object ?? {};
        editing = null;
      }
      const list = (o.collapsedCategories ?? []).join('\0');
      if (list !== shutFrom) {
        shutFrom = list;
        shut = new Set(o.collapsedCategories ?? []);
      }
      seen = signature();
      draw();
    };
    const signature = () => `${readOnly()}|${cx.el.hasAttribute('hide-header')}|${options()?.schema ? 'schema' : ''}`;

    sync();

    return {
      update: sync,
      // `read-only` and `hide-header` are attributes of the element, which this learns of at the next draw
      render() {
        if (box.isConnected && editing === null && signature() !== seen) {
          seen = signature();
          draw();
        }
      },
      dispose: () => show(false),
    };
  },
};
export default part;
