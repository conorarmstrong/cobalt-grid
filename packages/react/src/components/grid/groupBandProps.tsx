import React from 'react';
import { Icon } from './icons.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import type { HeaderContext } from './Header.js';

interface Input {
  options: GroupHeaderOptions;
  names?: Record<string, string>;
  band: { name: string; key: string };
  level: number;
  keys: string[];
  collapsed: boolean;
  ctx: Pick<HeaderContext<unknown>, 't' | 'toggleGroupBand' | 'renameGroup'>;
  renaming: string | null;
  setRenaming: (key: string | null) => void;
}

/**
 * What `groupHeaders` adds to a group header cell: the props to spread on it and its content. The
 * content is a rename box, your own component, or the icon, name and arrow.
 */
export function groupBandProps({ options, names, band, level, keys, collapsed, ctx, renaming, setRenaming }: Input) {
  const { name: original, key } = band;
  const shown = (options.names ?? names)?.[key] || original;
  const collapsible = keys.length > 1;
  const params = { name: shown, key, level, collapsible, collapsed, toggle: () => collapsible && ctx.toggleGroupBand(key, keys) };
  const chevron = collapsible ? <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={11} /> : null;
  const done = (text: string | null) => {
    setRenaming(null);
    const next = text?.trim() || original;
    if (text === null || next === shown) return;
    options.onRename?.({ key, level, name: next, previousName: shown });
    ctx.renameGroup?.(key, next);
  };
  return {
    children: !original ? null : renaming === key ? (
      <input
        className="cg-header-rename"
        autoFocus
        defaultValue={shown}
        aria-label={ctx.t('renameGroup')}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') done(e.currentTarget.value);
          else if (e.key === 'Escape') done(null);
        }}
        onBlur={(e) => renaming === key && done(e.currentTarget.value)}
      />
    ) : options.render ? (
      options.render({ ...params, chevron })
    ) : (
      <>
        {options.icon && <span className="cg-header-icon">{options.icon(params)}</span>}
        <span className="cg-header-label">{shown}</span>
        {chevron}
      </>
    ),
    props: {
      onClick: (e: React.MouseEvent) => {
        const hit = e.target instanceof Element ? e.target.closest('button, a, input, select, textarea, [role="button"]') : null;
        if (renaming === key || (hit && hit !== e.currentTarget)) return;
        if (original) options.onClick?.(params, e);
        params.toggle();
      },
      onDoubleClick: options.rename && original ? () => setRenaming(key) : undefined,
      onContextMenu:
        options.onContextMenu && original
          ? (e: React.MouseEvent) => {
              e.preventDefault();
              options.onContextMenu?.(params, e);
            }
          : undefined,
    },
  };
}
