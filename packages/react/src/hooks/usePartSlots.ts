import { useSyncExternalStore } from 'react';
import { PARTS } from '../components/partRegistry.js';
import { PART_PROPS } from '../components/partTriggers.js';

const parts = Object.values(PARTS);
const subscribe = (notify: () => void) => {
  const off = parts.map((p) => p.subscribe(notify));
  return () => off.forEach((f) => f());
};
const status = () => parts.map((p) => p.status()).join();
const idle = () => '';

/**
 * Asks for the parts the props switch on, and draws the grid again when one arrives. A part is wanted while one of its props is set: a
 * value that is not empty, and for a list not an empty one. The part is read with its own `get()`.
 */
export function usePartSlots(props: object): void {
  const get = (k: string) => (props as Record<string, unknown>)[k];
  for (const n in PART_PROPS) {
    const on = (PART_PROPS[n as keyof typeof PART_PROPS] as readonly string[]).some((k) => (Array.isArray(get(k)) ? (get(k) as unknown[]).length > 0 : !!get(k)));
    if (on) PARTS[n as keyof typeof PARTS].request();
  }
  useSyncExternalStore(subscribe, status, idle);
}
