'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useValueState } from '../../hooks/useValueState.js';
import type { LazyStatus } from '@cobalt-grid/core';
import { sideBarPart } from '../lazyParts.js';
import type { SideBarOptions } from './panelTypes.js';

const idle = (): LazyStatus => 'idle';

export interface SideBarControl<T> {
  enabled: boolean;
  options: SideBarOptions<T>;
  /** The key of the open panel, or `null` */
  open: string | null;
  setOpen: (key: string | null) => void;
  /** The side bar's code, once it has loaded */
  part: ReturnType<typeof sideBarPart.get>;
}

/** The side bar's open panel, which the app may control, and its lazy part. */
export function useSideBar<T>(option: boolean | SideBarOptions<T> | undefined, onLoadFailed: () => void): SideBarControl<T> {
  const enabled = !!option;
  const options: SideBarOptions<T> = typeof option === 'object' ? option : {};
  const [open, setOwn] = useValueState<string | null>(
    options.open,
    null,
    options.open !== undefined && options.onOpenChange !== undefined
  );
  useSyncExternalStore(sideBarPart.subscribe, sideBarPart.status, idle);
  const failed = useRef(onLoadFailed);
  failed.current = onLoadFailed;
  useEffect(() => {
    if (enabled) sideBarPart.load().catch(() => failed.current());
  }, [enabled]);
  const setOpen = (key: string | null) => {
    setOwn(key);
    options.onOpenChange?.(key);
  };
  return { enabled, options, open, setOpen, part: enabled ? sideBarPart.get() : undefined };
}
