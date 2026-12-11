import { useCallback, useEffect, useRef, useState } from 'react';
import type { ColumnKey, RowId } from '@cobalt-grid/core';

/** A cell to flash, by row id and column key. */
export interface FlashCellRef {
  rowId: RowId;
  colKey: ColumnKey;
}

export interface FlashOptions {
  /** How long the flash lasts, in milliseconds. From 50 to 60000. Default 900. */
  duration?: number;
  /** The colour: `'up'` is green, `'down'` is red, `'neutral'` uses the accent colour. Default `'neutral'`. */
  tone?: 'up' | 'down' | 'neutral';
}

/** One flash in progress on a cell. `seq` changes to start the animation again. */
export interface CellFlash {
  seq: number;
  duration: number;
  tone: 'up' | 'down' | 'neutral';
}

export const DEFAULT_FLASH_MS = 900;
const MIN_FLASH_MS = 50;
const MAX_FLASH_MS = 60000;
/** More cells than this in one call are ignored, so a call cannot hold the page */
export const MAX_FLASH_CELLS = 5000;

export function clampFlashDuration(duration: number | undefined): number {
  if (duration === undefined || !Number.isFinite(duration)) return DEFAULT_FLASH_MS;
  return Math.min(MAX_FLASH_MS, Math.max(MIN_FLASH_MS, duration));
}

type RowFlashes = ReadonlyMap<ColumnKey, CellFlash>;

/**
 * Flashes on cells that code asked for. Each row has its own map, which is replaced when it
 * changes, so only the rows involved draw again. Flashes end by themselves.
 */
export function useCellFlash() {
  const [rows, setRows] = useState<ReadonlyMap<RowId, RowFlashes>>(() => new Map());
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const seq = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const live = timers.current;
    return () => {
      for (const t of live) clearTimeout(t);
      live.clear();
    };
  }, []);

  const flashCells = useCallback((cells: FlashCellRef[], options?: FlashOptions) => {
    if (!Array.isArray(cells) || cells.length === 0) return;
    const duration = clampFlashDuration(options?.duration);
    const tone = options?.tone === 'up' || options?.tone === 'down' ? options.tone : 'neutral';
    const mine = ++seq.current;
    const added: FlashCellRef[] = [];
    const next = new Map(rowsRef.current);
    const limit = Math.min(cells.length, MAX_FLASH_CELLS);
    for (let i = 0; i < limit; i++) {
      const c = cells[i];
      if (!c || c.colKey === undefined || c.rowId === undefined) continue;
      const row = new Map(next.get(c.rowId));
      row.set(c.colKey, { seq: mine, duration, tone });
      next.set(c.rowId, row);
      added.push(c);
    }
    if (added.length === 0) return;
    rowsRef.current = next;
    setRows(next);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      // A later flash on the same cell has its own timer, and keeps its entry
      const now = new Map(rowsRef.current);
      let changed = false;
      for (const c of added) {
        const row = now.get(c.rowId);
        if (row?.get(c.colKey)?.seq !== mine) continue;
        const rest = new Map(row);
        rest.delete(c.colKey);
        if (rest.size === 0) now.delete(c.rowId);
        else now.set(c.rowId, rest);
        changed = true;
      }
      if (!changed) return;
      rowsRef.current = now;
      setRows(now);
    }, duration);
    timers.current.add(timer);
  }, []);

  return { flashRows: rows, flashCells };
}
