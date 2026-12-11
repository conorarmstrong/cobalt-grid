'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { sideBarPart } from '../lazyParts.js';
import type { SideBarOptions } from './panelTypes.js';

const loadStatus = (): LazyStatus => 'idle';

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
  const enabled = option !== undefined && option !== false;
  const options: SideBarOptions<T> = typeof option === 'object' ? option : {};
  const [own, setOwn] = useState<string | null>(options.defaultOpen ?? null);
  const controlled = options.open !== undefined;
  const open = controlled ? (options.open ?? null) : own;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const openRef = useRef(open);
  openRef.current = open;

  const setOpen = useCallback((key: string | null) => {
    if (openRef.current === key) return;
    if (optionsRef.current.open === undefined) setOwn(key);
    optionsRef.current.onOpenChange?.(key);
  }, []);

  useSyncExternalStore(sideBarPart.subscribe, sideBarPart.status, loadStatus);
  const failed = useRef(onLoadFailed);
  failed.current = onLoadFailed;
  useEffect(() => {
    if (!enabled || sideBarPart.get()) return;
    sideBarPart.load().catch(() => failed.current());
  }, [enabled]);

  return { enabled, options, open, setOpen, part: enabled ? sideBarPart.get() : undefined };
}
