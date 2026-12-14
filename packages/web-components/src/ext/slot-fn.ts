import type { SlotFn } from './types.js';

/** Runs a `SlotFn` into a box it keeps, and cleans up what the function left. See `SlotFn` for what a function may return. */
export class SlotRun {
  /** The element the function draws into. It takes no box of its own. */
  readonly box = document.createElement('span');
  #placed: Node | null = null;
  #text: Text | null = null;
  #done: (() => void) | null = null;

  constructor() {
    this.box.style.display = 'contents';
  }

  run<P>(fn: SlotFn<P>, params: P): void {
    this.#done?.();
    this.#done = null;
    const out = fn(params, this.box);
    if (typeof out === 'function') return void (this.#done = out);
    const node = typeof out === 'string' ? ((this.#text ??= document.createTextNode('')).data = out, this.#text) : out instanceof Node ? out : null;
    if (!node || node === this.#placed) return;
    if (this.#placed?.parentNode === this.box) this.#placed.parentNode.removeChild(this.#placed);
    this.box.append(node);
    this.#placed = node;
  }

  dispose(): void {
    this.#done?.();
    this.#done = null;
    this.box.remove();
  }
}
