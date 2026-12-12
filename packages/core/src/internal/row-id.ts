import type { RowId } from '../types.js';

/** An id that is not in `taken`: the id itself when free, else `id-copy`, `id-copy-2` and so on. */
export function freeRowId(id: RowId, taken: { has(id: RowId): boolean }): RowId {
  if (!taken.has(id)) return id;
  let n = 1;
  for (;;) {
    const next = `${String(id)}-copy${n > 1 ? `-${n}` : ''}`;
    if (!taken.has(next)) return next;
    n++;
  }
}
