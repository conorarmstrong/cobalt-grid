import type { Operation } from './protocol.js';

/**
 * Where a `SyncClient` keeps its unsent edits, so they outlive a reload. The app supplies it.
 * `data` is an opaque string. Use one key for each table and each signed-in user.
 * Every call must settle: a mutation is not sent until `save` has.
 */
export interface SyncStorage {
  load(): string | null | undefined | Promise<string | null | undefined>;
  save(data: string): void | Promise<void>;
  clear(): void | Promise<void>;
}

const VERSION = 1;

export interface StoredState {
  table: string;
  /** The client instance that wrote this. Used to see that another one has taken over. */
  owner: string;
  clientId: string;
  nextMutationId: number;
  inflight: { mutationId: string; clientId: string; sentAt: number; ops: StoredOp[] } | null;
  queue: StoredOp[];
}

/** `undo` marks an operation from undo or redo, which is never resent after a conflict. */
export type StoredOp = Operation & { undo?: true };

export function encodeState(state: StoredState): string {
  return JSON.stringify({ v: VERSION, ...state });
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 1;
const isId = (v: unknown): boolean => typeof v === 'string' && v !== '';

function isOp(o: unknown): boolean {
  if (!isObject(o) || !isId(o.key)) return false;
  if (o.op === 'set') return isId(o.column) && 'value' in o && 'before' in o && typeof o.baseVersion === 'number';
  if (o.op === 'add') return isObject(o.values);
  if (o.op === 'move') return o.afterKey === null || typeof o.afterKey === 'string';
  return o.op === 'remove';
}

const isOps = (v: unknown): boolean => Array.isArray(v) && v.every(isOp);

/** Null when the data is not a state this version wrote. */
export function decodeState(data: string): StoredState | null {
  let s: unknown;
  try {
    s = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isObject(s) || s.v !== VERSION) return null;
  if (!isId(s.table) || !isId(s.owner) || !isId(s.clientId)) return null;
  if (!isCount(s.nextMutationId) || !isOps(s.queue)) return null;
  const f = s.inflight;
  if (f !== null) {
    if (!isObject(f) || !isId(f.mutationId) || !isId(f.clientId) || typeof f.sentAt !== 'number' || !isOps(f.ops)) return null;
  }
  return s as unknown as StoredState;
}
