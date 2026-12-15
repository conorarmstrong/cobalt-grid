import type React from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { IconName, IconOverrides } from './icons.js';
import type { LocaleText, Translate } from './locale.js';
import type { StatusBarItem, ToolbarItem } from './Toolbar.js';
import type { TooltipOptions } from './tooltips.js';
import type { SavedFiltersOptions } from './filterTools.js';
import type { PersistStateOptions } from '../../hooks/usePersistedState.js';
import type { ChatOptions } from './chatTypes.js';

/** What a side bar panel is told when it draws. */
export interface SideBarPanelParams<T = Record<string, unknown>> {
  api: CobaltGridApi<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  /** Closes the side bar */
  close: () => void;
  /** The grid's `localeText` and `locale` */
  localeText?: Partial<LocaleText>;
  locale?: string;
  /** The side bar's `savedFilters` and `filterExpression` options, for the built-in filters panel */
  savedFilters?: boolean | SavedFiltersOptions;
  filterExpression?: boolean;
  /** The grid's `chat` prop, for the chat panel */
  chat?: ChatOptions;
  /** Set when `enableVoiceInput` is on, with its language */
  voice?: { lang?: string } | null;
  /** The grid's `aiSampleRows` */
  sampleRows?: number;
}

/** A panel of your own. `icon` is a built-in icon name, or any element. */
export interface SideBarPanel<T = Record<string, unknown>> {
  key: string;
  title: string;
  icon?: IconName | React.ReactNode;
  render: (params: SideBarPanelParams<T>) => React.ReactNode;
}

export interface SideBarOptions<T = Record<string, unknown>> {
  /** The panels, in order. A name picks one the grid provides, such as `'columns'`. Default is every one the grid provides. */
  panels?: Array<string | SideBarPanel<T>>;
  /**
   * The key of the open panel, or `null` for none. Applied on mount and again when it changes.
   * With `onOpenChange` too, it is controlled. Default `null`.
   */
  open?: string | null;
  /** Fired when the user or `api.openSideBar` opens or closes a panel */
  onOpenChange?: (key: string | null) => void;
  /** Which edge it sits on. Default `'end'`. */
  position?: 'start' | 'end';
  /** The width of the open panel in pixels. Default 280. */
  width?: number;
  /** Shows saved filters in the filters panel. `true` keeps them in memory, or give a `storageKey`, or a list and `onChange`. Default off. */
  savedFilters?: boolean | SavedFiltersOptions;
  /** Shows a box in the filters panel where a filter is typed as an expression. Default off. */
  filterExpression?: boolean;
}

/** Props for the panels, the toolbar, the status bar, icons, tooltips, saved layouts and full screen. */
export interface PanelProps<T = Record<string, unknown>> {
  /** Draw your own icons in place of the built-in ones, by name. Each is an element or a function that returns one. */
  icons?: IconOverrides;
  /** Which parts the toolbar holds, in order. `'fill'` marks the gap that pushes the rest to the far end. Add your own as `{ key, render }`. */
  toolbarItems?: ToolbarItem<T>[];
  /**
   * Put a Pause and Resume button for live updates in the toolbar, for WCAG 2.2.2. While paused the grid holds
   * streamed updates and shows how many wait. Needs the default toolbar, or `'live'` in `toolbarItems`.
   */
  liveUpdatesControl?: boolean;
  /** Which parts the status bar holds, in order. Add your own as `{ key, render }`. */
  statusBarItems?: StatusBarItem<T>[];
  /** Tooltips the grid draws in place of the browser's. `true` takes the defaults. */
  tooltips?: boolean | TooltipOptions;
  /** Save the layout to storage as it changes, and apply it on load. A string is the key. */
  persistState?: string | PersistStateOptions;
  /** A toolbar button and `api.setFullScreen` to fill the screen with the grid. Default `false`. */
  enableFullScreen?: boolean;
  /** Fired when the grid enters or leaves full screen */
  onFullScreenChange?: (on: boolean) => void;
  /** A side bar of panels beside the rows. `true` shows the panels the grid provides. */
  sideBar?: boolean | SideBarOptions<T>;
}

/** What the grid's `api` gains from the side bar, full screen and saved layouts. */
export interface PanelApi {
  /** Enter or leave full screen. Needs `enableFullScreen`. */
  setFullScreen: (on: boolean) => void;
  isFullScreen: () => boolean;
  /** Open a side bar panel by key, or the first one without a key */
  openSideBar: (key?: string) => void;
  closeSideBar: () => void;
  /** The key of the open side bar panel, or `null` */
  getSideBarPanel: () => string | null;
  /** Forget the layout saved by `persistState` */
  clearSavedState: () => void;
}
