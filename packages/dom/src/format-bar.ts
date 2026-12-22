import type { CellBorder, CellFormat, CellFormatPatch, ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import type { cellFormatsPart } from '@cobalt-grid/core/internal';

// The formatting toolbar: font, colours, borders, alignment and number format for the selected cells. Both grids mount this one element.

type Lib = NonNullable<ReturnType<typeof cellFormatsPart.get>>;
type Say = (key: string, vars?: Record<string, string | number>) => string;

export interface FormatBarOptions<T> {
  engine: GridEngine<T>;
  /** The loaded `cellFormats` part of core */
  lib: Lib;
  t: Say;
  /** Whether a cell can be edited, where the host has a rule of its own */
  canEdit?: (col: ColumnDef<T>, row: GridRow<T>) => boolean;
  /** Tells a screen reader what was done */
  announce: (text: string) => void;
}

export interface FormatBar {
  el: HTMLElement;
  /** Shows the format of the active cell. The bar does it by itself when the grid's state changes. */
  update(): void;
  dispose(): void;
}

const NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Grey', 'Black', 'White'] as const;
const FILLS = ['#ff7c80', '#ffc000', '#ffff00', '#92d050', '#9bc2e6', '#ccc0da', '#d9d9d9', '#000000', '#ffffff'];
const TEXTS = ['#c00000', '#c55a11', '#bf9000', '#00803c', '#0563c1', '#7030a0', '#7f7f7f', '#000000', '#ffffff'];

const ICONS = {
  left: 'M2.5 4h11M2.5 8h7M2.5 12h9',
  center: 'M2.5 4h11M4.5 8h7M3.5 12h9',
  right: 'M2.5 4h11M6.5 8h7M4.5 12h9',
  wrap: 'M2.5 4h11M2.5 8h8.5a2 2 0 0 1 0 4H8M9.5 10.3 7.8 12l1.7 1.7M2.5 12h2.5',
  clear: 'M3 13h10M5.5 10.5 2.8 7.8l5-5 5.4 5.4-2.3 2.3zM5.3 5.3l5.4 5.4',
} as const;

// No colour, so the line is drawn in the text colour and shows in a dark theme too
const LINE: CellBorder = { style: 'thin' };
const SIDES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const;

export function createFormatBar<T>({ engine, lib, t, canEdit, announce }: FormatBarOptions<T>): FormatBar {
  const doc = document;
  const el = doc.createElement('div');
  el.className = 'cg-fmt-bar';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', t('fmtBar'));

  const make = (tag: string, cls: string): HTMLElement => {
    const e = doc.createElement(tag);
    e.className = cls;
    return e;
  };
  const done = (count: number): void => {
    if (count > 0) announce(t('announceFormatted', { count }));
  };
  const apply = (patch: Parameters<Lib['formatSelection']>[1]): void => done(lib.formatSelection(engine, patch, canEdit));
  /** Draws the state of each control from the format of the active cell */
  const shows: Array<(f: CellFormat) => void> = [];

  const button = (label: string, content: Node, run: () => void): HTMLButtonElement => {
    const b = make('button', 'cg-fmt-btn') as HTMLButtonElement;
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.append(content);
    // A press must not take the focus, and with it the selection's outline, from the grid
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', run);
    return b;
  };
  const icon = (d: string): SVGSVGElement => {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries({ width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  };
  const letter = (text: string, cls: string): HTMLElement => {
    const s = make('span', `cg-fmt-letter ${cls}`);
    s.textContent = text;
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  const group = (...items: HTMLElement[]): void => {
    const g = make('span', 'cg-fmt-group');
    g.append(...items);
    el.append(g);
  };
  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'wrap', label: string, content: Node): HTMLElement => {
    const b = button(label, content, () => done(lib.toggleFormat(engine, key, canEdit)));
    shows.push((f) => b.setAttribute('aria-pressed', String(Boolean(f[key]))));
    return b;
  };
  const select = (label: string, options: Array<[string, string]>, run: (value: string) => void): HTMLSelectElement => {
    const s = make('select', 'cg-fmt-select') as HTMLSelectElement;
    s.setAttribute('aria-label', label);
    s.title = label;
    for (const [value, text] of options) s.append(new Option(text, value));
    s.addEventListener('change', () => run(s.value));
    return s;
  };

  let closePalette: ((focus: boolean) => void) | null = null;
  const palette = (key: 'fill' | 'color', label: string, colours: string[], content: HTMLElement): HTMLElement => {
    const box = make('span', 'cg-fmt-colour');
    const swatch = make('span', 'cg-fmt-ink');
    content.append(swatch);
    const open = button(label, content, () => (closePalette && box.contains(pop) ? closePalette(false) : show()));
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-expanded', 'false');
    const pop = make('div', 'cg-fmt-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', label);
    const pick = (value: string | null): void => {
      apply({ [key]: value } as CellFormatPatch);
      closePalette?.(true);
    };
    colours.forEach((c, i) => {
      const b = button(t(`fmt${NAMES[i]}`), doc.createTextNode(''), () => pick(c));
      b.className = 'cg-fmt-swatch';
      b.style.backgroundColor = c;
      pop.append(b);
    });
    const none = button(t('fmtNoColor'), doc.createTextNode(t('fmtNoColor')), () => pick(null));
    none.className = 'cg-fmt-none';
    const own = doc.createElement('input');
    own.type = 'color';
    own.className = 'cg-fmt-custom';
    own.setAttribute('aria-label', t('fmtCustom'));
    own.title = t('fmtCustom');
    own.addEventListener('change', () => pick(own.value));
    pop.append(none, own);
    const outside = (e: Event): void => {
      if (!e.composedPath().includes(box)) closePalette?.(false);
    };
    const show = (): void => {
      closePalette?.(false);
      const now = lib.activeFormat(engine)[key];
      if (now && /^#[0-9a-f]{6}$/i.test(now)) own.value = now;
      box.append(pop);
      open.setAttribute('aria-expanded', 'true');
      doc.addEventListener('pointerdown', outside, true);
      closePalette = (focus) => {
        closePalette = null;
        doc.removeEventListener('pointerdown', outside, true);
        const had = pop.contains((pop.getRootNode() as Document | ShadowRoot).activeElement);
        pop.remove();
        open.setAttribute('aria-expanded', 'false');
        if (focus && had) open.focus();
      };
      (pop.firstElementChild as HTMLElement).focus();
    };
    pop.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closePalette?.(true);
    });
    shows.push((f) => {
      swatch.style.backgroundColor = f[key] ?? '';
    });
    box.append(open);
    return box;
  };

  const align = (['left', 'center', 'right'] as const).map((way) => {
    const b = button(t(way === 'left' ? 'fmtAlignLeft' : way === 'center' ? 'fmtAlignCenter' : 'fmtAlignRight'), icon(ICONS[way]), () => apply({ align: lib.activeFormat(engine).align === way ? null : way }));
    shows.push((f) => b.setAttribute('aria-pressed', String(f.align === way)));
    return b;
  });

  const borders = select(t('fmtBorders'), [['', t('fmtBorders')], ['all', t('fmtBorderAll')], ['outer', t('fmtBorderOuter')], ['top', t('fmtBorderTop')], ['bottom', t('fmtBorderBottom')], ['none', t('fmtBorderNone')]], (value) => {
    // It names actions, so it goes back to its label
    borders.value = '';
    // The sides of a border are left and right on screen, and the first column is on the right in a right-to-left grid
    const rtl = getComputedStyle(el).direction === 'rtl';
    apply((r, c, n) => {
      const on = value === 'all' ? [true, true, true, true] : value === 'none' ? [false, false, false, false] : [r === n.r0, c === (rtl ? n.c0 : n.c1), r === n.r1, c === (rtl ? n.c1 : n.c0)].map((edge, i) => edge && (value === 'outer' || (value === 'top' && i === 0) || (value === 'bottom' && i === 2)));
      const patch: CellFormatPatch = {};
      SIDES.forEach((side, i) => {
        if (on[i]) patch[side] = LINE;
        else if (value === 'none') patch[side] = null;
      });
      return patch;
    });
  });

  const money = (): string => {
    const s = engine.getState();
    const col = s.activeCell ? s.visibleColumns[s.activeCell.colIndex] : undefined;
    const currency = col?.currency ?? 'USD';
    let symbol = currency;
    try {
      symbol = new Intl.NumberFormat('en', { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
    } catch {
      // Not a currency code. It is shown as it is.
    }
    return `"${symbol.replace(/"/g, '')}"#,##0.00`;
  };
  const CODES: Record<string, () => string | null> = { general: () => null, number: () => '#,##0.00', currency: money, percent: () => '0.00%', date: () => 'yyyy-mm-dd' };
  const numbers = select(t('fmtNumber'), [['general', t('fmtGeneral')], ['number', t('fmtNumberPlain')], ['currency', t('fmtCurrency')], ['percent', t('fmtPercent')], ['date', t('fmtDate')]], (value) => {
    if (CODES[value]) apply({ numberFormat: CODES[value]() });
  });
  // A format an Excel file brought is shown by its code
  const other = new Option('', 'other');
  shows.push(({ numberFormat: code }) => {
    const known = code ? Object.keys(CODES).find((k) => CODES[k]() === code) : 'general';
    if (known) other.remove();
    else {
      other.text = code!;
      numbers.append(other);
    }
    numbers.value = known ?? 'other';
  });

  group(
    toggle('bold', t('fmtBold'), letter('B', 'cg-fmt-b')),
    toggle('italic', t('fmtItalic'), letter('I', 'cg-fmt-i')),
    toggle('underline', t('fmtUnderline'), letter('U', 'cg-fmt-u')),
    toggle('strikethrough', t('cfStrike'), letter('S', 'cg-fmt-s'))
  );
  group(palette('fill', t('fmtFill'), FILLS, letter('◪', '')), palette('color', t('fmtColor'), TEXTS, letter('A', 'cg-fmt-a')), borders);
  group(...align, toggle('wrap', t('fmtWrap'), icon(ICONS.wrap)));
  group(numbers, button(t('fmtClear'), icon(ICONS.clear), () => apply(null)));

  // One stop for Tab. The arrow keys move between the controls, as a toolbar does.
  const controls = [...el.querySelectorAll<HTMLElement>('button, select')];
  controls.forEach((c, i) => (c.tabIndex = i === 0 ? 0 : -1));
  const hold = (at: HTMLElement): void => controls.forEach((c) => (c.tabIndex = c === at ? 0 : -1));
  el.addEventListener('focusin', (e) => {
    if (controls.includes(e.target as HTMLElement)) hold(e.target as HTMLElement);
  });
  el.addEventListener('keydown', (e) => {
    const at = controls.indexOf(e.target as HTMLElement);
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    const to = e.key === 'ArrowRight' ? at + step : e.key === 'ArrowLeft' ? at - step : e.key === 'Home' ? 0 : e.key === 'End' ? controls.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    controls[(to + controls.length) % controls.length].focus();
  });

  const update = (): void => {
    const s = engine.getState();
    // Nothing can be formatted in a read-only grid, or while a server holds the rows
    el.hidden = s.readOnly || s.serverSide.enabled;
    if (el.hidden) closePalette?.(false);
    const f = lib.activeFormat(engine);
    for (const show of shows) show(f);
  };
  const off = engine.subscribe(update);
  update();
  return {
    el,
    update,
    dispose() {
      off();
      closePalette?.(false);
      el.remove();
    },
  };
}
