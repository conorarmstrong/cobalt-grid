import {
  AA_RATIO,
  BUILT_IN_THEME_NAMES,
  DESIGNER_FORMATS,
  DESIGNER_GROUPS,
  ICON_SET_NAMES,
  SAMPLE_ROWS,
  SAMPLE_STATUSES,
  THEME_TITLES,
  contrastChecks,
  contrastGrade,
  exportDesignerTheme,
  tokenOverrides,
  type CobaltTheme,
  type CreateThemeOptions,
  type DesignerFormat,
  type IconSetName,
  type ThemeDensity,
  type ThemeTokenName,
  type ThemeTokens,
} from '@cobalt-grid/dom/theme';
import { defineCobaltGridElement, type CobaltGridElement } from './index.js';
import { addShadowCss } from './shadow-css.js';
import { applyTheme, createTheme, themeFromTokens } from './theme.js';

// The theme designer of the custom element: `<cobalt-theme-designer>`. It has a live preview grid, an editor for every theme token, contrast
// checks, toggles for common grid attributes, and export as CSS, `createTheme` code, DTCG tokens or Tokens Studio tokens. It also imports
// token files. Give it a grid with `for` (the id of a `<cobalt-grid>`) or the `grid` property and it edits that grid in place, with no preview of
// its own. The token groups, the contrast checks, the sample rows and the export text are the React designer's, from `@cobalt-grid/dom/theme`.
// This is its own entry, so a page that does not import it does not download it.

/** What `cobalt-theme-change` carries. */
export interface ThemeChangeDetail {
  theme: CobaltTheme;
  /** The grid attributes that are on, such as `floating-filters` */
  gridAttributes: string[];
}

/** The grid attributes the designer toggles, with the label of each */
const GRID_TOGGLES: ReadonlyArray<{ attr: string; label: string }> = [
  { attr: 'floating-filters', label: 'Floating filters' },
  { attr: 'group-panel', label: 'Group panel' },
  { attr: 'row-selection', label: 'Row selection' },
  { attr: 'formula-bar', label: 'Formula bar' },
  { attr: 'undo-buttons', label: 'Undo buttons' },
  { attr: 'export-menu', label: 'Export menu' },
  { attr: 'zoom-control', label: 'Zoom control' },
  { attr: 'pagination', label: 'Pages' },
];

type Tab = 'theme' | 'grid' | 'export';
const TABS: ReadonlyArray<[Tab, string]> = [
  ['theme', 'Theme'],
  ['grid', 'Grid'],
  ['export', 'Export'],
];

const HEX6 = /^#[0-9a-f]{6}$/i;
const PX = /^(-?[\d.]+)px$/;

const STYLES = `
:host{display:block;color-scheme:light dark;color:CanvasText;background:Canvas;padding:12px;border-radius:8px;font:13px/1.45 system-ui,sans-serif}
:host([hidden]){display:none}
*{box-sizing:border-box}
.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,380px);gap:12px;align-items:start}
@media (max-width:760px){.layout{grid-template-columns:minmax(0,1fr)}}
.panel{border:1px solid color-mix(in srgb,CanvasText 18%,transparent);border-radius:8px;padding:12px;background:Canvas;min-width:0}
.side{overflow-y:auto}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bar.split{justify-content:space-between}
button{font:inherit;padding:4px 10px;border-radius:6px;cursor:pointer;border:1px solid color-mix(in srgb,CanvasText 28%,transparent);background:ButtonFace;color:ButtonText}
button[aria-selected=true],button[aria-pressed=true]{background:CanvasText;color:Canvas}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid Highlight;outline-offset:1px}
fieldset{border:0;padding:0;margin:0 0 12px}
legend{font-weight:650;font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:0}
.field{display:grid;grid-template-columns:130px minmax(0,1fr);gap:8px;align-items:center;padding:2px 0}
.field .row{display:flex;gap:4px}
input[type=text],input[type=number],select,textarea{font:inherit;min-width:0;width:100%;padding:2px 6px}
input[type=number]{width:70px;flex:none}
.check{display:flex;align-items:center;gap:8px;min-height:26px}
code{font-size:11px}
pre{margin:0;padding:10px;max-height:320px;overflow:auto;font-size:12px;background:color-mix(in srgb,CanvasText 6%,transparent);border-radius:6px}
pre code{font-size:inherit;color:inherit;background:transparent}
textarea{height:80px;font-family:monospace}
.note{margin:4px 0 0;font-size:12px;opacity:.75}
.warn{color:#b91c1c}
.ok{color:#15803d}
.contrast{margin-top:10px}
.contrast ul{margin:4px 0 0;padding-inline-start:18px}
.glass{padding:16px;background:linear-gradient(135deg,#1e2a78,#0f5f6e 55%,#6b2a14);border-radius:8px}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false) continue;
    if (k === 'value' || k === 'checked' || k === 'disabled') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids);
  return e;
};

let uid = 0;

export class CobaltThemeDesignerElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['for', 'height'];
  }

  #root: ShadowRoot;
  #id = `cgd${++uid}`;
  #opts: CreateThemeOptions<never> = { base: 'obsidian' };
  #overrides: Partial<ThemeTokens> = {};
  #attrs = new Set<string>();
  #tab: Tab = 'theme';
  #format: DesignerFormat = 'css';
  #importText = '';
  #importNote = '';
  #copied = '';
  #copyTimer: ReturnType<typeof setTimeout> | null = null;
  #copyReset: (() => void) | null = null;
  #lateGrid: MutationObserver | null = null;
  #theme: CobaltTheme;
  #gridRef: HTMLElement | string | null = null;
  #preview: CobaltGridElement | null = null;
  #target: HTMLElement | null = null;
  #undo: (() => void) | null = null;
  #targetAttrs = new Map<string, string | null>();
  #rows: Record<string, unknown>[] | undefined;
  #columns: unknown[] | undefined;
  #height = 380;
  #started = false;
  #initialSet = false;
  #layoutEl: HTMLElement;
  #previewBox: HTMLElement;
  #contrastBox: HTMLElement;
  #side: HTMLElement;
  #tokenInputs = new Map<ThemeTokenName, { text: HTMLInputElement; colour?: HTMLInputElement; px?: HTMLInputElement; mark: HTMLElement }>();
  #resetButton: HTMLButtonElement | null = null;
  #exportCode: HTMLElement | null = null;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: 'open' });
    addShadowCss(this.#root, STYLES, this.getAttribute('nonce') ?? undefined);
    this.#theme = createTheme(this.#options());
    this.#previewBox = el('div', { class: 'panel' });
    this.#contrastBox = el('div', { class: 'contrast', role: 'status', 'aria-live': 'polite' });
    this.#side = el('div', { class: 'panel side' });
    this.#layoutEl = el('div', { class: 'layout' }, this.#previewBox, this.#side);
    this.#root.append(this.#layoutEl);
  }

  /** The theme to start from. Read when the designer is first drawn, and again when it is set. */
  get initial(): CreateThemeOptions<never> {
    return this.#opts;
  }
  set initial(value: CreateThemeOptions<never> | undefined) {
    const { tokens, ...rest } = value ?? {};
    this.#initialSet = value !== undefined;
    this.#opts = { base: 'obsidian', ...rest };
    this.#overrides = { ...(tokens ?? {}) };
    if (this.#started) this.#changed(true);
  }

  /** The `<cobalt-grid>` to edit, or its id. Without one the designer shows a preview grid of its own. */
  get grid(): HTMLElement | string | null {
    return this.#gridRef;
  }
  set grid(value: HTMLElement | string | null) {
    this.#gridRef = value ?? null;
    if (this.#started) this.#bind();
  }

  /** Rows of the preview grid. Default is a sample table. */
  get rows(): Record<string, unknown>[] | undefined {
    return this.#rows;
  }
  set rows(value: Record<string, unknown>[] | undefined) {
    this.#rows = value;
    if (this.#preview) this.#preview.rows = value ?? this.#sampleRows();
  }

  /** Columns of the preview grid. Default is a sample set. Use with your own `rows`. */
  get columns(): unknown[] | undefined {
    return this.#columns;
  }
  set columns(value: unknown[] | undefined) {
    this.#columns = value;
    if (this.#preview) this.#preview.columns = (value ?? this.#sampleColumns()) as never;
  }

  /** Height of the preview grid in pixels. Default 380. */
  get height(): number {
    return this.#height;
  }
  set height(value: number) {
    this.#height = Number(value) > 0 ? Number(value) : 380;
    if (this.#preview) this.#preview.setAttribute('height', String(this.#height));
    this.#side.style.maxHeight = `${this.#height + 160}px`;
  }

  /** The theme as it is now */
  get theme(): CobaltTheme {
    return this.#theme;
  }

  /** The grid attributes that are on */
  get gridAttributes(): string[] {
    return GRID_TOGGLES.filter((t) => this.#attrs.has(t.attr)).map((t) => t.attr);
  }

  connectedCallback(): void {
    if (this.#started) {
      this.#bind();
      return;
    }
    this.#started = true;
    this.setAttribute('role', this.getAttribute('role') ?? 'group');
    if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Theme designer');
    if (this.hasAttribute('height')) this.#height = Number(this.getAttribute('height')) || 380;
    this.#side.style.maxHeight = `${this.#height + 160}px`;
    defineCobaltGridElement();
    this.#theme = createTheme(this.#options());
    this.#bind();
    this.#drawSide();
    this.#drawContrast();
    this.#emit();
  }

  disconnectedCallback(): void {
    this.#unbind();
    if (this.#copyTimer) clearTimeout(this.#copyTimer);
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === 'height') this.height = Number(value);
    else if (name === 'for' && this.#started) this.#bind();
  }

  #options(): CreateThemeOptions<never> {
    return { ...this.#opts, ...(Object.keys(this.#overrides).length ? { tokens: this.#overrides } : {}) };
  }

  #sampleRows(): Record<string, unknown>[] {
    return SAMPLE_ROWS.map((r) => ({ ...r }));
  }

  #sampleColumns(): unknown[] {
    return [
      { key: 'name', title: 'Name', width: 150, editable: true, pinned: 'left' },
      { key: 'team', title: 'Team', width: 110 },
      { key: 'status', title: 'Status', width: 110, dataType: 'badge', options: SAMPLE_STATUSES.map((s) => ({ label: s.label, value: s.label, color: s.color })) },
      { key: 'progress', title: 'Progress', width: 140, dataType: 'progress' },
      { key: 'budget', title: 'Budget', width: 100, dataType: 'currency', decimals: 0, editable: true },
      { key: 'shipped', title: 'Shipped', width: 80, dataType: 'boolean' },
    ];
  }

  // The grid it edits: the one given, or a preview of its own
  #bind(): void {
    this.#unbind();
    const ref = this.#gridRef ?? this.getAttribute('for');
    const found = typeof ref === 'string' ? (this.getRootNode() as Document | ShadowRoot).getElementById?.(ref) ?? document.getElementById(ref) : ref;
    this.#target = (found as HTMLElement | null) ?? null;
    this.#previewBox.replaceChildren();
    if (this.#target) {
      this.#previewBox.hidden = false;
      this.#layoutEl.style.gridTemplateColumns = 'minmax(0,1fr)';
      this.#previewBox.append(el('p', { class: 'note' }, `Editing the grid ${this.#target.id ? `"${this.#target.id}"` : 'you gave'}.`), this.#contrastBox);
      for (const t of GRID_TOGGLES) this.#targetAttrs.set(t.attr, this.#target.getAttribute(t.attr));
      // With no start theme given, the grid's own theme is where the designer starts
      const own = this.#target.getAttribute('theme') as (typeof BUILT_IN_THEME_NAMES)[number] | null;
      if (!this.#initialSet && own && (BUILT_IN_THEME_NAMES as readonly string[]).includes(own) && this.#opts.base !== own) {
        this.#opts = { ...this.#opts, base: own };
        this.#theme = createTheme(this.#options());
        this.#drawSide();
      }
      // What the grid has on already is where the toggles start
      this.#attrs = new Set(GRID_TOGGLES.filter((t) => this.#targetAttrs.get(t.attr) !== null).map((t) => t.attr));
    } else {
      this.#layoutEl.style.gridTemplateColumns = '';
      const preview = document.createElement('cobalt-grid') as CobaltGridElement;
      preview.setAttribute('height', String(this.#height));
      preview.columns = (this.#columns ?? this.#sampleColumns()) as never;
      preview.rows = (this.#rows ?? this.#sampleRows()) as never;
      this.#preview = preview;
      this.#previewBox.append(el('div', { class: this.#theme.base === 'liquid-glass' ? 'glass' : '' }, preview), this.#contrastBox);
    }
    this.#apply();
    // A grid named by `for` that is not in the page yet is looked for again as the page grows
    if (!this.#target && typeof ref === 'string' && typeof MutationObserver !== 'undefined') {
      this.#lateGrid = new MutationObserver(() => {
        if (((this.getRootNode() as Document | ShadowRoot).getElementById?.(ref) ?? document.getElementById(ref)) && this.isConnected) this.#bind();
      });
      this.#lateGrid.observe(document, { childList: true, subtree: true });
    }
  }

  #unbind(): void {
    this.#undo?.();
    this.#undo = null;
    this.#lateGrid?.disconnect();
    this.#lateGrid = null;
    if (this.#target) {
      for (const [attr, v] of this.#targetAttrs) {
        // An attribute the page changed since is the page's now
        const written = this.#attrs.has(attr) ? (v ?? '') : null;
        if (this.#target.getAttribute(attr) !== written) continue;
        if (v === null) this.#target.removeAttribute(attr);
        else this.#target.setAttribute(attr, v);
      }
    }
    this.#targetAttrs.clear();
    this.#target = null;
    this.#preview = null;
  }

  #apply(): void {
    const target = this.#target ?? this.#preview;
    if (!target) return;
    this.#undo?.();
    this.#undo = applyTheme(target, this.#theme);
    if (this.#target) {
      for (const t of GRID_TOGGLES) {
        if (this.#attrs.has(t.attr)) this.#target.setAttribute(t.attr, this.#targetAttrs.get(t.attr) ?? '');
        else this.#target.removeAttribute(t.attr);
      }
    } else if (this.#preview) {
      for (const t of GRID_TOGGLES) this.#preview.toggleAttribute(t.attr, this.#attrs.has(t.attr));
      const glass = this.#preview.parentElement;
      if (glass) glass.className = this.#theme.base === 'liquid-glass' ? 'glass' : '';
    }
  }

  #emit(): void {
    this.dispatchEvent(new CustomEvent<ThemeChangeDetail>('cobalt-theme-change', { detail: { theme: this.#theme, gridAttributes: this.gridAttributes }, bubbles: true, composed: true }));
  }

  /** Something changed. `rebuild` redraws the panel, as a change of the base does. A token edit only updates the fields. */
  #changed(rebuild: boolean): void {
    this.#theme = createTheme(this.#options());
    this.#apply();
    this.#drawContrast();
    if (rebuild) this.#drawSide();
    else {
      this.#refreshTokens();
      if (this.#exportCode) this.#exportCode.textContent = this.#exported();
    }
    this.#emit();
  }

  #drawContrast(): void {
    const { checks, failing } = contrastChecks(this.#theme);
    const list = el('ul');
    for (const c of checks) {
      const li = el('li', {}, `${c.label}: `);
      if (c.ratio === null) li.append(c.note);
      else li.append(el('span', { class: c.ratio < AA_RATIO ? 'warn' : 'ok' }, `${c.ratio.toFixed(2)}:1 ${contrastGrade(c.ratio)}`));
      list.append(li);
    }
    this.#contrastBox.replaceChildren(
      el('strong', {}, 'WCAG contrast'),
      ' ',
      failing > 0 ? el('span', { class: 'warn' }, `${failing} pair${failing === 1 ? '' : 's'} below ${AA_RATIO}:1.`) : el('span', { class: 'ok' }, `Every pair that can be measured meets AA (${AA_RATIO}:1).`),
      list
    );
  }

  #set(patch: Partial<CreateThemeOptions<never>>, clear = false): void {
    this.#opts = { ...this.#opts, ...patch };
    if (clear) this.#overrides = {};
    this.#changed(true);
  }

  #setToken(name: ThemeTokenName, value: string): void {
    const baseValue = createTheme({ ...this.#opts }).tokens[name];
    const next = { ...this.#overrides };
    if (value === baseValue) delete next[name];
    else next[name] = value;
    this.#overrides = next;
    this.#changed(false);
  }

  #refreshTokens(): void {
    for (const [name, f] of this.#tokenInputs) {
      const v = this.#theme.tokens[name];
      if (this.#root.activeElement !== f.text) f.text.value = v;
      if (f.colour) {
        if (HEX6.test(v)) f.colour.value = v;
      }
      const px = PX.exec(v);
      if (f.px && px && this.#root.activeElement !== f.px) f.px.value = px[1];
      f.mark.textContent = this.#overrides[name] !== undefined ? ' *' : '';
    }
    if (this.#resetButton) this.#resetButton.disabled = !Object.keys(this.#overrides).length;
  }

  #exported(): string {
    return exportDesignerTheme(this.#format, this.#theme, this.#options(), {
      from: '@cobalt-grid/web-components/theme',
      usage: "// import { applyTheme } from '@cobalt-grid/web-components/theme';\n// applyTheme(document.querySelector('cobalt-grid'), theme);",
    });
  }

  #copy(id: string, text: string, button: HTMLButtonElement, label: string): void {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        this.#copied = id;
        button.textContent = 'Copied';
        if (this.#copyTimer) clearTimeout(this.#copyTimer);
        // The button of an earlier Copy gets its label back now
        this.#copyReset?.();
        this.#copyReset = () => {
          this.#copied = '';
          button.textContent = label;
          this.#copyReset = null;
        };
        this.#copyTimer = setTimeout(() => this.#copyReset?.(), 1500);
      })
      // A refused write (no permission, no focus) leaves the button as it was
      .catch(() => undefined);
  }

  #select<V extends string>(label: string, value: V | undefined, values: readonly V[], on: (v: V | undefined) => void, names?: (v: V) => string, none?: string): HTMLElement {
    const s = el('select', { 'data-k': label });
    if (none !== undefined) s.append(el('option', { value: '' }, none));
    for (const v of values) s.append(el('option', { value: v }, names ? names(v) : v));
    s.value = value ?? '';
    s.addEventListener('change', () => on((s.value || undefined) as V | undefined));
    return el('label', { class: 'field' }, el('span', {}, label), s);
  }

  #tokenRow(name: ThemeTokenName): HTMLElement {
    const v = this.#theme.tokens[name];
    const id = `${this.#id}-${name.slice(2)}`;
    const mark = el('span', { title: 'Edited' });
    const text = el('input', { id, type: 'text', value: v, spellcheck: 'false' });
    text.addEventListener('input', () => this.#setToken(name, text.value));
    const row = el('div', { class: 'row' });
    const entry: { text: HTMLInputElement; colour?: HTMLInputElement; px?: HTMLInputElement; mark: HTMLElement } = { text, mark };
    if (HEX6.test(v)) {
      const colour = el('input', { type: 'color', value: v, 'aria-label': `${name} colour picker` });
      colour.addEventListener('input', () => this.#setToken(name, colour.value));
      entry.colour = colour;
      row.append(colour);
    }
    const px = PX.exec(v);
    if (px) {
      const num = el('input', { type: 'number', value: px[1], 'aria-label': `${name} in pixels` });
      num.addEventListener('input', () => num.value !== '' && this.#setToken(name, `${num.value}px`));
      entry.px = num;
      row.append(num);
    }
    row.append(text);
    this.#tokenInputs.set(name, entry);
    mark.textContent = this.#overrides[name] !== undefined ? ' *' : '';
    return el('div', { class: 'field' }, el('label', { for: id }, el('code', {}, name), mark), row);
  }

  #drawSide(): void {
    const had = (this.#root.activeElement as HTMLElement | null)?.dataset?.k;
    const tabId = (t: Tab) => `${this.#id}-tab-${t}`;
    const panelId = (t: Tab) => `${this.#id}-panel-${t}`;
    this.#tokenInputs.clear();
    this.#resetButton = null;
    this.#exportCode = null;

    const list = el('div', { role: 'tablist', 'aria-label': 'Designer', class: 'bar' });
    const show = (t: Tab, focus = false): void => {
      this.#tab = t;
      this.#drawSide();
      if (focus) (this.#root.getElementById(tabId(t)) as HTMLElement | null)?.focus();
    };
    for (const [t, label] of TABS) {
      const b = el('button', { id: tabId(t), type: 'button', role: 'tab', 'aria-selected': String(this.#tab === t), tabindex: this.#tab === t ? '0' : '-1', ...(this.#tab === t ? { 'aria-controls': panelId(t) } : {}) }, label);
      b.addEventListener('click', () => show(t));
      list.append(b);
    }
    list.addEventListener('keydown', (e) => {
      const at = TABS.findIndex(([t]) => t === this.#tab);
      const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
      if (to === null) return;
      e.preventDefault();
      show(TABS[(to + TABS.length) % TABS.length][0], true);
    });
    list.style.marginBottom = '10px';

    const body = el('div', { role: 'tabpanel', id: panelId(this.#tab), 'aria-labelledby': tabId(this.#tab) });
    if (this.#tab === 'theme') this.#drawTheme(body);
    else if (this.#tab === 'grid') this.#drawGrid(body);
    else this.#drawExport(body);
    this.#side.replaceChildren(list, body);
    if (had) this.#side.querySelector<HTMLElement>(`[data-k="${had}"]`)?.focus();
  }

  #drawTheme(body: HTMLElement): void {
    const o = this.#opts;
    const names = (v: string) => THEME_TITLES[v as keyof typeof THEME_TITLES];
    const parts = el('fieldset', {}, el('legend', {}, 'Parts'));
    parts.append(
      this.#select('Base theme', o.base, BUILT_IN_THEME_NAMES, (v) => this.#set({ base: v }, true), names),
      this.#select('Colours from', o.colours, BUILT_IN_THEME_NAMES, (v) => this.#set({ colours: v }, true), names, 'Same as base'),
      this.#select('Controls from', o.inputs, BUILT_IN_THEME_NAMES, (v) => this.#set({ inputs: v }), names, 'Same as base'),
      this.#select<IconSetName>('Icons', typeof o.icons === 'string' ? o.icons : undefined, ICON_SET_NAMES, (v) => this.#set({ icons: v }), undefined, 'Built-in'),
      this.#select<ThemeDensity>('Density', o.density, ['compact', 'default', 'comfortable'], (v) => this.#set({ density: v }), undefined, 'Same as base'),
      el('p', { class: 'note' }, 'Changing the base or the colours clears edits to single tokens.')
    );
    body.append(parts);
    for (const g of DESIGNER_GROUPS) {
      const set = el('fieldset', {}, el('legend', {}, g.title));
      for (const t of g.tokens) set.append(this.#tokenRow(t));
      body.append(set);
    }
    const reset = el('button', { type: 'button', 'data-k': 'reset', disabled: !Object.keys(this.#overrides).length }, 'Reset edits');
    reset.addEventListener('click', () => {
      this.#overrides = {};
      this.#changed(true);
    });
    this.#resetButton = reset;
    body.append(reset);
  }

  #drawGrid(body: HTMLElement): void {
    const set = el('fieldset', {}, el('legend', {}, 'Options'));
    for (const t of GRID_TOGGLES) {
      const box = el('input', { type: 'checkbox', checked: this.#attrs.has(t.attr) });
      box.addEventListener('change', () => {
        if (box.checked) this.#attrs.add(t.attr);
        else this.#attrs.delete(t.attr);
        this.#apply();
        code.textContent = this.#gridCode();
        this.#emit();
      });
      set.append(el('label', { class: 'check' }, box, t.label));
    }
    const code = el('code', {}, this.#gridCode());
    const copy = el('button', { type: 'button' }, this.#copied === 'grid' ? 'Copied' : 'Copy attributes');
    copy.addEventListener('click', () => this.#copy('grid', code.textContent ?? '', copy, 'Copy attributes'));
    body.append(set, el('div', { class: 'bar split' }, el('strong', {}, 'Attributes'), copy), el('pre', { tabindex: '0' }, code));
  }

  #gridCode(): string {
    const on = this.gridAttributes;
    return `<cobalt-grid${on.length ? `\n  ${on.join('\n  ')}\n` : ' '}></cobalt-grid>`;
  }

  #drawExport(body: HTMLElement): void {
    const code = el('code', {}, this.#exported());
    this.#exportCode = code;
    const bar = el('div', { class: 'bar' });
    bar.style.marginBottom = '8px';
    const buttons: Array<[DesignerFormat, HTMLButtonElement]> = [];
    for (const f of DESIGNER_FORMATS) {
      const b = el('button', { type: 'button', 'aria-pressed': String(this.#format === f.id) }, f.label);
      b.addEventListener('click', () => {
        this.#format = f.id;
        for (const [id, x] of buttons) x.setAttribute('aria-pressed', String(id === f.id));
        code.textContent = this.#exported();
      });
      buttons.push([f.id, b]);
      bar.append(b);
    }
    const copy = el('button', { type: 'button' }, this.#copied === 'export' ? 'Copied' : 'Copy');
    copy.addEventListener('click', () => this.#copy('export', code.textContent ?? '', copy, 'Copy'));
    bar.append(copy);

    const area = el('textarea', { 'aria-label': 'Token JSON', placeholder: 'Paste a DTCG or Tokens Studio file' });
    area.value = this.#importText;
    const note = el('span', { role: 'status' }, this.#importNote);
    const run = el('button', { type: 'button', disabled: !this.#importText.trim() }, 'Import');
    area.addEventListener('input', () => {
      this.#importText = area.value;
      run.disabled = !area.value.trim();
    });
    run.addEventListener('click', () => {
      try {
        const skipped: string[] = [];
        const t = themeFromTokens(this.#importText, { onSkip: (p) => skipped.push(p) });
        const next: CreateThemeOptions<never> = { base: t.base, name: t.name, density: t.density, icons: t.iconSet, rowHeight: t.rowHeight };
        this.#opts = next;
        this.#overrides = tokenOverrides(next, t.tokens);
        this.#importNote = `Imported "${t.name}".${skipped.length ? ` Skipped ${skipped.length} token${skipped.length === 1 ? '' : 's'} it did not know.` : ''}`;
      } catch (e) {
        this.#importNote = `Could not import: ${e instanceof Error ? e.message : String(e)}`;
        note.textContent = this.#importNote;
        return;
      }
      this.#changed(true);
    });
    body.append(
      bar,
      el('pre', { tabindex: '0' }, code),
      el('fieldset', { style: 'margin-top:12px' }, el('legend', {}, 'Import tokens'), area, el('div', { class: 'bar' }, run, note))
    );
  }
}

/** Defines `<cobalt-theme-designer>`. It is called on import. */
export function defineThemeDesignerElement(tagName = 'cobalt-theme-designer'): void {
  if (!customElements.get(tagName)) customElements.define(tagName, CobaltThemeDesignerElement);
}
defineThemeDesignerElement();

declare global {
  interface HTMLElementTagNameMap {
    'cobalt-theme-designer': CobaltThemeDesignerElement;
  }
}
