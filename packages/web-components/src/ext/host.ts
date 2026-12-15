import type { FormulaSheet, GridEngine, GridState } from '@cobalt-grid/core';
import type { RenderFeature, ViewOptions } from '@cobalt-grid/dom/internal';
import type { HeaderViewOptions } from '@cobalt-grid/dom/header';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import type { GridContext } from '../context.js';
import type { EditController } from '../edit.js';
import type { ContextMenuParams, MenuEntry } from '../extras-types.js';
import { PARTS, type PartDef } from './registry.js';

// The part host: what a lazy part of the element is given, and the code that loads and runs the parts. It is itself a lazy module. The
// element holds only the names that switch a part on (triggers.ts), loads this when one is set, and calls into it from a few places.

/** What the element hands the host. Kept to the few things only the element can do. */
export interface PartBridge<T extends Record<string, unknown>> {
  ctx: GridContext<T>;
  /** Draws the grid again, which asks every part for its view options */
  paint(): void;
  /** The column layout of the last draw, or null before the first */
  layout(): ColumnLayout<T> | null;
  /** Adds a feature to the shared view, kept for as long as the element lives */
  feat(feature: RenderFeature<T>): void;
  /** Adds a style sheet to the shadow root */
  css(css: string): void;
  /** Shows a short notice and announces it */
  notify(text: string): void;
  /** Puts a step on the undo history of the element's editing, which Undo and Redo and Ctrl+Z reach. False while the editing code has not loaded. */
  undo(label: string, action: { undo(): void; redo(): void }): boolean;
  /** The formula sheet of the element, given the rows and the view the engine holds now. */
  sheet(): FormulaSheet<T>;
}

/** The places a part may put an element of its own. */
export type PartSlot = 'title' | 'toolbar' | 'footer' | 'popups' | 'side';

/** What a part is given when it installs. Everything it adds is taken away again when it is disposed. */
export interface PartCx<T extends Record<string, unknown> = Record<string, unknown>> {
  readonly el: HTMLElement;
  readonly engine: GridEngine<T>;
  readonly ctx: GridContext<T>;
  readonly root: ShadowRoot;
  /** The value of a property of the element, such as the one that switched the part on */
  prop<V = unknown>(name: string): V | undefined;
  /** Options for the shared view, merged over the element's at every draw. Keep a function and its result steady between draws, or the view redraws every cell. */
  options(fn: (options: ViewOptions<T>, state: GridState<T>) => Partial<ViewOptions<T>>): void;
  /** Features of the shared view, such as a cell decoration */
  features(...features: Array<RenderFeature<T>>): void;
  /** Loads the cell features of the view, as the grid does for a column that decorates cells */
  cells(): void;
  /** Entries for the cell menu, which shows with `context-menu`. Gets the entries so far and returns the whole list. */
  menu(fn: (params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]): void;
  /** A box in the grid's own markup: above the toolbar, in it, under the status bar, a layer over the whole grid (`popups`, in the shadow root), or beside the rows (`side`, which narrows them) */
  slot(name: PartSlot): HTMLElement;
  /** The editing code, which paste, fill and undo go through. Null until it has loaded, which is just after the grid is drawn. */
  edit(): EditController<T> | null;
  /** The formula sheet, given the rows and the view the engine holds now. Formulas load apart from it, so it may not be able to work formulas out yet. */
  sheet(): FormulaSheet<T>;
  /** Takes keys in the grid before the grid does. Return true to say the key was used. Return 'skip' to keep the key from the grid and leave it to the browser. */
  key(fn: (event: KeyboardEvent) => boolean | 'skip' | void): void;
  css(css: string): void;
  /** Makes a change of the part one step of Undo and Redo, with the functions that take it back and do it again */
  undoable(label: string, action: { undo(): void; redo(): void }): void;
  /** Options for the header view, such as `slots` for content of your own in the cells. Keep the values steady between draws. */
  header(options: Partial<HeaderViewOptions<T>>): void;
  /** Holds the pinned areas to a width, in pixels, as `pinnedMaxWidth` does. A side left out is not held. Draws the grid again when it changes. */
  caps(caps: { left?: number; right?: number } | undefined): void;
  /** The column layout of the last draw: widths, pinned areas and the cap on them. Null before the grid has drawn. */
  layout(): ColumnLayout<T> | null;
  redraw(): void;
  notify(text: string): void;
  /** Sets another part going, or tells it that a trigger changed, as the element does for a property. Resolves when the part has installed. */
  ask(name: string): Promise<unknown>;
  /** Raises an event of the element, which must be one the registry line names */
  emit(name: string, detail: Record<string, unknown>): void;
}

/** What `install` may give back. */
export interface PartHandle<T extends Record<string, unknown>> {
  /** A property or attribute of the part changed, or was set again */
  update?(name: string): void;
  /** The grid drew, or its state changed */
  render?(state: GridState<T>): void;
  /** Methods of the element that the part answers, by name from the registry line */
  methods?: Record<string, (...args: never[]) => unknown>;
  /** Called when the element leaves the page and when the part is replaced. Whatever the part added through `cx` goes without this. */
  dispose?(): void;
}

export interface ElementPart<T extends Record<string, unknown> = Record<string, unknown>> {
  install(cx: PartCx<T>): PartHandle<T> | void;
}

export interface PartHost<T extends Record<string, unknown> = Record<string, unknown>> {
  /** Whether a part has asked for the cell features */
  cells: boolean;
  /** The options parts give the header view */
  readonly header: Partial<HeaderViewOptions<T>>;
  /** The widths parts hold the pinned areas to */
  readonly caps: { left?: number; right?: number } | undefined;
  /** A trigger was set or changed. A method returns what the part gives back. */
  ask(name: string, args?: unknown[]): Promise<unknown>;
  options(base: ViewOptions<T>, state: GridState<T>): ViewOptions<T>;
  menu(params: ContextMenuParams<T>, defaults: MenuEntry[]): MenuEntry[];
  render(state: GridState<T>): void;
  /** The element left the page. The parts go after a macrotask, so a move in the page keeps them. They come back with the next render if their triggers are still set. */
  stop(): void;
  /** The element has another engine. The parts go now and come back with the next render, on the new engine. */
  reset(): void;
}

interface Live<T extends Record<string, unknown>> {
  handle: PartHandle<T> | void;
  undo: Array<() => void>;
  options: Array<(o: ViewOptions<T>, s: GridState<T>) => Partial<ViewOptions<T>>>;
  menu: Array<(p: ContextMenuParams<T>, d: MenuEntry[]) => MenuEntry[]>;
  header?: Partial<HeaderViewOptions<T>>;
  caps?: { left?: number; right?: number };
}

const SLOT_CLASS: Record<PartSlot, string> = { title: 'cg-title-slot', toolbar: 'cg-toolbar-slot', footer: 'cg-footer-slot', popups: 'cg-popups', side: 'cg-side-slot' };

/** Whether a trigger is set: a property that is truthy, or an attribute that is there */
const isOn = (el: Element, name: string, attr: boolean): boolean => (attr ? el.hasAttribute(name) : Boolean((el as unknown as Record<string, unknown>)[name]));

export function createPartHost<T extends Record<string, unknown>>(el: HTMLElement & { gridEngine: GridEngine<T> }, bridge: PartBridge<T>): PartHost<T> {
  const lives = new Map<string, Live<T>>();
  const loading = new Set<string>();
  const added = new Set<RenderFeature<T>>();
  // Parts that want to start but have no grid to start in yet, or that the element took away and may need again
  const waiting = new Set<string>();
  // Calls of a method that came before its part could install: they run when it has, and are dropped if the element leaves first
  const queued = new Map<string, Array<(run: boolean) => void>>();
  // Parts whose code could not load, so a method call that waited for one is settled rather than queued
  const failed = new Set<string>();
  // The style sheets a part added, which stay in the shadow root when the part goes
  const styled = new Set<string>();
  const byName = new Map<string, { id: string; def: PartDef; attr: boolean; method: boolean }>();
  for (const id of Object.keys(PARTS)) {
    const def = PARTS[id];
    for (const n of def.props ?? []) byName.set(n, { id, def, attr: false, method: false });
    for (const n of def.attrs ?? []) byName.set(n, { id, def, attr: true, method: false });
    for (const n of def.methods ?? []) byName.set(n, { id, def, attr: false, method: true });
    if (def.columns) byName.set('columns', { id, def, attr: false, method: false });
  }
  const ready = (): boolean => el.isConnected && el.shadowRoot?.querySelector('.wrap') != null;
  const wrap = (): HTMLElement => el.shadowRoot!.querySelector('.wrap') as HTMLElement;

  const host: PartHost<T> = {
    cells: false,
    get header() {
      let out: Partial<HeaderViewOptions<T>> = {};
      for (const live of lives.values()) if (live.header) out = { ...out, ...live.header };
      return out;
    },
    get caps() {
      for (const live of lives.values()) if (live.caps) return live.caps;
      return undefined;
    },
    ask(name, args) {
      // `@id` starts a part for a reason other than a property: the element found a column option that the part draws
      if (name[0] === '@') return start(name.slice(1));
      const hit = byName.get(name);
      if (!hit) return Promise.resolve(undefined);
      const run = (): unknown => {
        const live = lives.get(hit.id);
        if (hit.method) return (live?.handle?.methods?.[name] as ((...a: unknown[]) => unknown) | undefined)?.(...(args ?? []));
        live?.handle?.update?.(name);
        return undefined;
      };
      if (lives.has(hit.id)) return Promise.resolve(run());
      if (!hit.method && !isOn(el, name, hit.attr)) return Promise.resolve(undefined);
      return start(hit.id).then(() => (lives.has(hit.id) || !hit.method ? run() : failed.has(hit.id) ? undefined : new Promise((done) => (queued.get(hit.id) ?? queued.set(hit.id, []).get(hit.id)!).push((go) => done(go ? run() : undefined)))));
    },
    options(base, state) {
      let out = base;
      for (const live of lives.values()) {
        for (const fn of live.options) out = { ...out, ...fn(out, state) };
      }
      return out;
    },
    menu(params, defaults) {
      let out = defaults;
      for (const live of lives.values()) for (const fn of live.menu) out = fn(params, out);
      return out;
    },
    render(state) {
      if (waiting.size > 0 && ready()) for (const id of [...waiting]) void start(id);
      for (const live of lives.values()) live.handle?.render?.(state);
    },
    stop() {
      // An element moved in the page leaves and comes back in one task, and keeps what its parts have open
      setTimeout(() => {
        if (!el.isConnected) host.reset();
      });
    },
    reset() {
      for (const [id, live] of lives) {
        live.handle?.dispose?.();
        for (const undo of live.undo.splice(0).reverse()) undo();
        waiting.add(id);
      }
      lives.clear();
      for (const list of queued.values()) for (const f of list.splice(0)) f(false);
      host.cells = false;
    },
  };

  /** Loads a part and installs it, once the grid is on the page */
  function start(id: string): Promise<void> {
    if (lives.has(id) || loading.has(id)) return Promise.resolve();
    loading.add(id);
    waiting.delete(id);
    failed.delete(id);
    return PARTS[id].load().then(
      (mod) => {
        loading.delete(id);
        if (lives.has(id)) return;
        if (!ready()) {
          waiting.add(id);
          return;
        }
        install(id, mod.default as unknown as ElementPart<T>);
      },
      () => {
        loading.delete(id);
        failed.add(id);
        bridge.notify(bridge.ctx.t('loadFailed'));
      }
    );
  }

  function install(id: string, part: ElementPart<T>): void {
    const live: Live<T> = { handle: undefined, undo: [], options: [], menu: [] };
    lives.set(id, live);
    const events = new Set(PARTS[id].events ?? []);
    const cx: PartCx<T> = {
      el,
      engine: el.gridEngine,
      ctx: bridge.ctx,
      root: el.shadowRoot!,
      prop: (name) => (el as unknown as Record<string, never>)[name],
      options(fn) {
        live.options.push(fn);
        bridge.paint();
      },
      features(...features) {
        // A part that installs again after the element came back must not add its features twice
        for (const f of features) {
          if (added.has(f)) continue;
          bridge.feat(f);
          added.add(f);
        }
      },
      cells() {
        host.cells = true;
        bridge.paint();
      },
      menu(fn) {
        live.menu.push(fn);
      },
      slot(name) {
        const box = document.createElement('div');
        box.className = SLOT_CLASS[name];
        const w = wrap();
        if (name === 'title') w.prepend(box);
        else if (name === 'toolbar') w.querySelector('.toolbar')?.append(box);
        // The popups sit over the grid, and the grid clips what is inside it
        else if (name === 'popups') el.shadowRoot!.append(box);
        else if (name === 'side') {
          // The rows and the box go in a row of their own, which goes again when the last box does
          const rows = w.querySelector('.gridbox') as HTMLElement;
          let row = rows.parentElement!.classList.contains('cg-side-row') ? rows.parentElement! : null;
          if (!row) {
            row = document.createElement('div');
            row.className = 'cg-side-row';
            row.style.cssText = 'display:flex;flex:1;min-height:0;min-width:0';
            rows.before(row);
            row.append(rows);
          }
          row.append(box);
        } else w.append(box);
        live.undo.push(() => {
          const row = box.parentElement;
          box.remove();
          if (name === 'side' && row?.classList.contains('cg-side-row') && row.childElementCount === 1) row.replaceWith(row.firstElementChild!);
        });
        return box;
      },
      edit: () => (el as unknown as { edit: EditController<T> | null }).edit,
      sheet: () => bridge.sheet(),
      key(fn) {
        const on = (e: Event) => {
          const used = fn(e as KeyboardEvent);
          if (used) {
            if (used === true) e.preventDefault();
            e.stopPropagation();
          }
        };
        const w = wrap();
        w.addEventListener('keydown', on, true);
        live.undo.push(() => w.removeEventListener('keydown', on, true));
      },
      header(options) {
        live.header = { ...live.header, ...options };
        bridge.paint();
      },
      caps(caps) {
        const now = live.caps;
        if (now?.left === caps?.left && now?.right === caps?.right) return;
        live.caps = caps;
        bridge.paint();
      },
      css(css) {
        // A part that installs again after the element came back must not add its style sheet twice
        if (styled.has(css)) return;
        styled.add(css);
        bridge.css(css);
      },
      undoable: (label, action) => void (bridge.undo(label, action) || el.gridEngine.pushUndoAction(label, action)),
      layout: () => bridge.layout(),
      redraw: () => bridge.paint(),
      notify: (text) => bridge.notify(text),
      ask: (name) => host.ask(name),
      emit(name, detail) {
        if (!events.has(name)) throw new Error(`Part "${id}" raised "${name}", which its registry line does not name`);
        bridge.ctx.emit(name, detail);
      },
    };
    live.handle = part.install(cx);
    bridge.paint();
    // A part that draws from the grid's state is told it now, as it will be at each render
    live.handle?.render?.(el.gridEngine.getState());
    for (const f of queued.get(id)?.splice(0) ?? []) f(true);
  }

  return host;
}
