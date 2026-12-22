import '../locale-late.js';
import { cellFormatsPart } from '@cobalt-grid/core/internal';
import { createFormatBar, type FormatBar } from '@cobalt-grid/dom/format-bar';
import { FORMAT_CSS } from '@cobalt-grid/dom/feature-css';
import { isFormField } from '../selection-util.js';
import type { ElementPart } from './host.js';

// `enable-cell-formatting`: the toolbar that formats the selected cells, its keys and its entries in the cell menu. The bar is the shared
// one, which the React grid mounts too. Formats are drawn by the cell features whether or not this is on.

type Key = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'wrap';

const part: ElementPart = {
  install(cx) {
    const t = (key: string, vars?: Record<string, string | number>) => (cx.ctx.t as (key: string, vars?: Record<string, string | number>) => string)(key, vars);
    const on = () => cx.el.hasAttribute('enable-cell-formatting');
    const canEdit = (col: Parameters<typeof cx.ctx.isEditable>[0], row: Parameters<typeof cx.ctx.isEditable>[1]) => cx.ctx.isEditable(col, row);
    const announce = (text: string) => {
      const region = cx.root.querySelector('[aria-live]');
      if (region) region.textContent = text;
    };
    const said = (count: number) => {
      if (count > 0) announce(t('announceFormatted', { count }));
    };
    cx.css(`${FORMAT_CSS}.cg-fmt-bar{flex-basis:100%;border:0;padding:0}`);
    const slot = cx.slot('toolbar');
    slot.style.display = 'contents';
    let bar: FormatBar | null = null;
    let words = '';
    let gone = false;
    const draw = () => {
      const lib = cellFormatsPart.get();
      const now = t('fmtBar');
      // A change of language makes the bar again
      if (bar && (!on() || words !== now)) {
        bar.dispose();
        bar = null;
      }
      if (bar || !on() || !lib) return;
      words = now;
      bar = createFormatBar({ engine: cx.engine, lib, t, canEdit, announce });
      slot.append(bar.el);
    };
    cellFormatsPart.load().then(() => {
      if (!gone) draw();
    }, () => cx.notify(t('loadFailed')));

    // An editor and a text box keep their own keys
    cx.key((e) => on() && !cx.engine.getState().editingCell && !isFormField(e.composedPath()[0] ?? null) && (cellFormatsPart.get()?.formatKey(cx.engine, e, said, canEdit) ?? false));
    cx.menu((_params, defaults) => {
      const lib = cellFormatsPart.get();
      const s = cx.engine.getState();
      if (!on() || !lib || s.readOnly || s.serverSide.enabled) return defaults;
      const toggle = (key: Key, label: string) => ({ kind: 'item' as const, label, onSelect: () => said(lib.toggleFormat(cx.engine, key, canEdit)) });
      return [
        ...defaults,
        { kind: 'separator' },
        toggle('bold', t('fmtBold')),
        toggle('italic', t('fmtItalic')),
        toggle('underline', t('fmtUnderline')),
        toggle('strikethrough', t('cfStrike')),
        toggle('wrap', t('fmtWrap')),
        { kind: 'item', label: t('fmtClear'), onSelect: () => said(lib.formatSelection(cx.engine, null, canEdit)) },
      ];
    });
    return {
      update: draw,
      render: draw,
      dispose() {
        gone = true;
        bar?.dispose();
      },
    };
  },
};

export default part;
