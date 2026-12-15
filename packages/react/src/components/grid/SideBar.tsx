import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { Icon, isIconName } from './icons.js';
import type { LocaleText, Translate } from './locale.js';
import type { SideBarOptions } from './panelTypes.js';
import type { ChatOptions } from './chatTypes.js';
import { resolvePanels } from './sideBarRegistry.js';

export interface SideBarProps<T> {
  options: SideBarOptions<T>;
  /** The key of the open panel, or `null` */
  open: string | null;
  onOpen: (key: string | null) => void;
  api: CobaltGridApi<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  /** Given to the built-in panels, which make their own words */
  localeText?: Partial<LocaleText>;
  locale?: string;
  /** With `groupPanelPosition="sideBar"`: when the Row groups panel shows */
  groupPanel?: 'always' | 'onlyWhenGrouping' | 'never';
  /** The grid's props: `chat` adds the chat panel, and `enableVoiceInput` and `aiSampleRows` go to it */
  grid: { chat?: ChatOptions; enableVoiceInput?: boolean | { lang?: string }; aiSampleRows?: number };
}

/** A grid narrower than this in pixels gets the panel over its rows, so the rows keep room (WCAG 1.4.10) */
const OVERLAY_BELOW = 520;

/** The strip of buttons and the open panel. It is a separate part, so the first paint does not carry it. */
export function SideBar<T>({ options, open, onOpen, api, engine, state, t, localeText, locale, groupPanel, grid }: SideBarProps<T>) {
  const id = useId();
  const stripRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [over, setOver] = useState(false);
  const grouped = state.grouping.columns.length > 0;
  const chat = grid.chat;
  const voice = grid.enableVoiceInput;
  const panels = useMemo(() => resolvePanels(options.panels, t, groupPanel, grouped, chat !== undefined), [options.panels, t, groupPanel, grouped, chat]);
  const current = panels.find((p) => p.key === open) ?? null;
  const start = options.position === 'start';

  const close = () => {
    const key = current?.key;
    onOpen(null);
    if (key) {
      const buttons = Array.from(stripRef.current?.querySelectorAll<HTMLElement>('[data-panel]') ?? []);
      buttons.find((b) => b.dataset.panel === key)?.focus({ preventScroll: true });
    }
  };

  // The grid's own width decides, not the screen's: the box that holds the rows and the bar. The panel leaves that width alone when it overlays, so this does not flip back and forth.
  useEffect(() => {
    const main = barRef.current?.parentElement;
    if (!main || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setOver(main.clientWidth < OVERLAY_BELOW));
    ro.observe(main);
    return () => ro.disconnect();
  }, []);

  const strip = (
    <div ref={stripRef} className="cg-sidebar-strip" role="toolbar" aria-orientation="vertical" aria-label={t('sideBar')}>
      {panels.map((p) => {
        const on = p.key === open;
        return (
          <button
            key={p.key}
            type="button"
            className={`cg-btn cg-btn-icon cg-sidebar-tab${on ? ' cg-sidebar-tab-on' : ''}`}
            data-panel={p.key}
            title={p.title}
            aria-label={p.title}
            aria-expanded={on}
            aria-controls={on ? `${id}-panel` : undefined}
            onClick={() => onOpen(on ? null : p.key)}
          >
            {typeof p.icon === 'string' && isIconName(p.icon) ? <Icon name={p.icon} /> : (p.icon ?? <Icon name="sideBar" />)}
          </button>
        );
      })}
    </div>
  );

  const panel = current && (
    <div
      id={`${id}-panel`}
      className="cg-sidebar-panel"
      role="region"
      aria-labelledby={`${id}-title`}
      style={options.width ? { width: options.width } : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="cg-sidebar-head">
        <strong id={`${id}-title`}>{current.title}</strong>
        <button type="button" className="cg-btn cg-btn-icon" title={t('sideBarClose')} aria-label={t('sideBarClose')} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="cg-sidebar-body">{current.render({ api, engine, state, t, close, localeText, locale, savedFilters: options.savedFilters, filterExpression: options.filterExpression, chat, voice: voice ? (typeof voice === 'object' ? voice : {}) : null, sampleRows: grid.aiSampleRows })}</div>
    </div>
  );

  return (
    <div ref={barRef} className={`cg-sidebar ${start ? 'cg-sidebar-start' : 'cg-sidebar-end'}${over ? ' cg-sidebar-over' : ''}`}>
      {start ? strip : panel}
      {start ? panel : strip}
    </div>
  );
}
