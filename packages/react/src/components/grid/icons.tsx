import React, { createContext, useContext } from 'react';

const PATHS = {
  sortAsc: 'M8 3v10M4 7l4-4 4 4',
  sortDesc: 'M8 13V3M4 9l4 4 4-4',
  filter: 'M2.5 3.5h11l-4.2 5v4l-2.6 1v-5z',
  menu: 'M3 4.5h10M3 8h10M3 11.5h10',
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  chevronLeft: 'M10 3.5 5.5 8 10 12.5',
  chevronsLeft: 'M8 3.5 3.5 8 8 12.5M12.5 3.5 8 8l4.5 4.5',
  chevronsRight: 'M8 3.5 12.5 8 8 12.5M3.5 3.5 8 8l-4.5 4.5',
  pin: 'M9.5 2.5l4 4-2.2.6-2.4 2.4.3 3-1.2 1.2-2.9-2.9L2.5 13.5M5.1 7.9l3 3',
  eyeOff: 'M2 2l12 12M6.5 6.6a2 2 0 0 0 2.9 2.8M4.2 4.4C2.7 5.4 1.8 7 1.5 8c.7 2 3 4.5 6.5 4.5 1 0 2-.2 2.8-.6M7 3.6c.3-.1.7-.1 1-.1 3.5 0 5.8 2.5 6.5 4.5-.2.7-.7 1.5-1.300 2.200',
  columns: 'M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10',
  download: 'M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10',
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8 14 14',
  undo: 'M5.5 3 2.5 6l3 3M2.5 6H9.5a4 4 0 0 1 0 8H6',
  redo: 'M10.5 3l3 3-3 3M13.5 6H6.5a4 4 0 0 0 0 8H10',
  chart: 'M2.5 13.5h11M4.5 11V7.5M8 11V3.5M11.5 11V6',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  check: 'M3 8.5 6.5 12 13 4.5',
  grip: 'M6 3.5v.01M6 8v.01M6 12.5v.01M10 3.5v.01M10 8v.01M10 12.5v.01',
  group: 'M2.5 3.5h11M5 8h8.5M7.5 12.5h6',
  autosize: 'M2.5 8h11M5 5.5 2.5 8 5 10.5M11 5.5l2.5 2.5L11 10.5',
  copy: 'M5.5 5.5h8v8h-8zM2.5 10.5v-8h8',
  paste: 'M5.5 3h-2v10.5h9V3h-2M5.5 2h5v2.5h-5z',
  cut: 'M4 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 10 12.5 2.5M11 10 3.5 2.5',
  trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 9h6l.5-9',
  plus: 'M8 3v10M3 8h10',
  expand: 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3',
  sigma: 'M12 3.5H4.5L8.5 8l-4 4.5H12',
  collapse: 'M6 3v3H3M10 3v3h3M6 13v-3H3M10 13v-3h3',
  sideBar: 'M2.5 3h11v10h-11zM10 3v10',
  pivot: 'M2.5 3h11v10h-11zM2.5 6.5h11M6 6.5v6.5',
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  title?: string;
}

/** Icons that point along the inline axis. They are mirrored in right-to-left layouts. */
const DIRECTIONAL = new Set<IconName>(['chevronRight', 'chevronLeft', 'chevronsLeft', 'chevronsRight', 'undo', 'redo']);

/** What replaces a built-in icon: an element, or a function that gets the name and size and returns one. */
export type IconOverride = React.ReactNode | ((params: { name: IconName; size: number }) => React.ReactNode);

/** Icons that replace the built-in ones, by name. Set with the grid's `icons` prop. */
export type IconOverrides = Partial<Record<IconName, IconOverride>>;

export const IconOverridesContext = createContext<IconOverrides | undefined>(undefined);

/** Inline stroke icon. Inherits `currentColor`, so it follows the theme. */
export const Icon: React.FC<IconProps> = ({ name, size = 14, className, title }) => {
  const custom = useContext(IconOverridesContext)?.[name];
  if (custom !== undefined && custom !== null) {
    const node = typeof custom === 'function' ? custom({ name, size }) : custom;
    return (
      <span
        className={`cg-icon cg-icon-custom${DIRECTIONAL.has(name) ? ' cg-icon-dir' : ''}${className ? ` ${className}` : ''}`}
        style={{ width: size, height: size }}
        aria-hidden={title ? undefined : true}
        role={title ? 'img' : undefined}
        aria-label={title}
      >
        {node}
      </span>
    );
  }
  return (
    <svg
      className={`cg-icon${DIRECTIONAL.has(name) ? ' cg-icon-dir' : ''}${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
};

/** True when `name` is one of the grid's icons, so text such as an emoji can be told from one. */
export const isIconName = (name: string): name is IconName => Object.prototype.hasOwnProperty.call(PATHS, name);
